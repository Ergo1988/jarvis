'use client';

import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Mic, MicOff, Activity, AlertCircle } from 'lucide-react';

export default function VoiceAssistant() {
  const [isConnected, setIsConnected] = useState(false);
  const [isError, setIsError] = useState(false);
  const [status, setStatus] = useState<string>('Ready');
  
  const wsRef = useRef<WebSocket | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nextStartTimeRef = useRef<number>(0);

  const pcmToBase64 = (float32Array: Float32Array) => {
    const int16Array = new Int16Array(float32Array.length);
    for (let i = 0; i < float32Array.length; i++) {
      let s = Math.max(-1, Math.min(1, float32Array[i]));
      int16Array[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
    }
    const buffer = int16Array.buffer;
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  };

  const playAudioChunk = (ctx: AudioContext, base64: string) => {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    const view = new DataView(bytes.buffer);
    const floatArray = new Float32Array(bytes.length / 2);
    for (let i = 0; i < floatArray.length; i++) {
        floatArray[i] = view.getInt16(i * 2, true) / 32768.0;
    }
    
    // Live API returns 24000Hz PCM
    const buffer = ctx.createBuffer(1, floatArray.length, 24000); 
    buffer.getChannelData(0).set(floatArray);
    
    if (nextStartTimeRef.current < ctx.currentTime) {
      nextStartTimeRef.current = ctx.currentTime;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(nextStartTimeRef.current);
    nextStartTimeRef.current += buffer.duration;
  };

  const connect = async () => {
    try {
      setIsError(false);
      setStatus('Connecting...');
      
      const wsUrl = `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/live`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = async () => {
        setStatus('Initializing Audio...');
        const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
        audioCtxRef.current = audioCtx;
        nextStartTimeRef.current = audioCtx.currentTime;

        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            streamRef.current = stream;
            
            const source = audioCtx.createMediaStreamSource(stream);
            sourceRef.current = source;
            
            // Note: ScriptProcessorNode is deprecated but highly compatible. 
            // AudioWorklet is better but more complex to setup inline.
            const processor = audioCtx.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;
            
            source.connect(processor);
            processor.connect(audioCtx.destination);
            
            processor.onaudioprocess = (e) => {
              if (ws.readyState === WebSocket.OPEN) {
                 const base64 = pcmToBase64(e.inputBuffer.getChannelData(0));
                 ws.send(JSON.stringify({ audio: base64 }));
              }
            };
            
            setIsConnected(true);
            setStatus('Listening');
        } catch (mediaErr) {
            console.error('Audio capture failed', mediaErr);
            setStatus('Mic Access Denied.');
            ws.close();
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.audio) {
            if (audioCtxRef.current) {
                playAudioChunk(audioCtxRef.current, msg.audio);
            }
          }
          if (msg.interrupted) { 
            if (audioCtxRef.current) {
                nextStartTimeRef.current = audioCtxRef.current.currentTime;
            }
          }
          if (msg.error) {
              console.error('Server error:', msg.error);
              setIsError(true);
              setStatus('Server Error');
              disconnect();
          }
        } catch(e) {}
      };

      ws.onerror = (e) => {
        setIsError(true);
        setStatus('Connection Failed');
      };

      ws.onclose = () => {
        disconnect();
      };
      
    } catch(err) {
      console.error(err);
      setIsError(true);
      setStatus('Initialization Failed');
    }
  };

  const disconnect = () => {
    setIsConnected(false);
    setStatus('Ready');
    
    if (processorRef.current) {
        processorRef.current.disconnect();
        processorRef.current = null;
    }
    if (sourceRef.current) {
        sourceRef.current.disconnect();
        sourceRef.current = null;
    }
    if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
    }
    if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(console.error);
        audioCtxRef.current = null;
    }
    if (wsRef.current) {
        if (wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.close();
        }
        wsRef.current = null;
    }
  };

  // Cleanup on unmount
  useEffect(() => {
      return () => {
          disconnect();
      };
  }, []);

  return (
    <div className="flex flex-col items-center justify-center p-8 w-full max-w-2xl mx-auto min-h-screen relative overflow-hidden">
      
      {/* Background Ambience */}
      <div className="absolute inset-0 pointer-events-none flex items-center justify-center opacity-10">
        <div className="w-[800px] h-[800px] bg-jarvis-blue rounded-full blur-[120px]" />
      </div>

      {/* Decorative HUD Elements */}
      <div className="absolute top-8 font-mono text-[10px] text-jarvis-blue/50 tracking-widest hidden md:block text-center w-full">
        J.A.R.V.I.S. INTERFACE
      </div>

      {/* Main Orb Center */}
      <div className="relative w-64 h-64 sm:w-80 sm:h-80 flex items-center justify-center z-10 mb-16">
        
        {/* Outer Ring 1 */}
        <motion.div 
          initial={{ rotate: 0 }}
          animate={{ rotate: 360 }}
          transition={{ duration: 40, repeat: Infinity, ease: "linear" }}
          className="absolute inset-0 border border-jarvis-blue/20 rounded-full border-dashed"
        />
        
        {/* Outer Ring 2 (Faster, opposite) */}
        <motion.div 
          initial={{ rotate: 360 }}
          animate={{ rotate: 0 }}
          transition={{ duration: 25, repeat: Infinity, ease: "linear" }}
          className="absolute inset-4 border border-jarvis-accent/30 rounded-full"
          style={{ clipPath: 'polygon(50% 0%, 100% 0, 100% 40%, 50% 50%, 0 40%, 0 0)' }}
        />

        {/* Outer Ring 3 */}
        <motion.div 
          initial={{ rotate: 0 }}
          animate={{ rotate: 360 }}
          transition={{ duration: 15, repeat: Infinity, ease: "linear" }}
          className="absolute inset-8 border border-jarvis-blue/40 rounded-full"
          style={{ clipPath: 'polygon(100% 50%, 100% 100%, 0 100%, 0 50%, 50% 50%)' }}
        />

        {/* Core Glow */}
        <motion.div 
          animate={{ 
            scale: isConnected ? [1, 1.1, 1] : 1,
            opacity: isConnected ? [0.6, 0.9, 0.6] : 0.3
          }}
          transition={{ 
            duration: 2, 
            repeat: Infinity,
            ease: "easeInOut"
          }}
          className={`w-32 h-32 rounded-full blur-xl ${isError ? 'bg-jarvis-alert' : 'bg-jarvis-blue'}`}
        />

        {/* Center UI */}
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <AnimatePresence mode="wait">
            {isConnected ? (
              <motion.div 
                key="active"
                initial={{ opacity: 0, scale: 0.5 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.5 }}
                className="text-jarvis-dark bg-jarvis-blue rounded-full p-6 shadow-[0_0_30px_rgba(0,229,255,0.6)]"
              >
                <Activity size={32} className="animate-pulse" />
              </motion.div>
            ) : isError ? (
              <motion.div 
                key="error"
                initial={{ opacity: 0, scale: 0.5 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.5 }}
                className="text-jarvis-alert bg-jarvis-alert/10 rounded-full p-4 border border-jarvis-alert shadow-[0_0_20px_rgba(255,170,0,0.4)] relative mt-[-20px]"
              >
                <AlertCircle size={24} />
              </motion.div>
            ) : (
              <motion.div 
                key="idle"
                initial={{ opacity: 0, scale: 0.5 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.5 }}
                className="w-16 h-16 rounded-full border-2 border-jarvis-blue/40 bg-jarvis-blue/5 flex items-center justify-center backdrop-blur-md"
              >
                <div className="w-2 h-2 rounded-full bg-jarvis-blue/60" />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Status Readout */}
      <div className="mb-10 text-center font-mono z-10 h-10 flex items-center justify-center">
        <span className={`text-sm tracking-[0.2em] uppercase ${isError ? 'text-jarvis-alert' : 'text-jarvis-blue/80'}`}>
          {status}
        </span>
      </div>

      {/* Control Button */}
      <button
        onClick={isConnected ? disconnect : connect}
        className="group relative z-10 flex items-center gap-3 px-8 py-4 rounded-none border border-jarvis-blue/50 bg-jarvis-blue/5 hover:bg-jarvis-blue/10 backdrop-blur-sm transition-all uppercase tracking-widest text-xs font-bold overflow-hidden"
      >
        <span className="absolute inset-x-0 bottom-0 h-[2px] bg-jarvis-blue scale-x-0 origin-left group-hover:scale-x-100 transition-transform duration-300" />
        <span className="absolute inset-x-0 top-0 h-[2px] bg-jarvis-blue scale-x-0 origin-right group-hover:scale-x-100 transition-transform duration-300" />
        
        {isConnected ? (
           <>
             <MicOff size={16} className="text-jarvis-blue" />
             Disengage
           </>
        ) : (
           <>
             <Mic size={16} className="text-jarvis-blue" />
             Initialize Link
           </>
        )}
      </button>

      {/* Minimal Footer */}
      <div className="absolute bottom-8 w-full max-w-sm flex items-end justify-between px-8 text-[10px] font-mono text-jarvis-blue/30 tracking-widest pointer-events-none">
         <div>VOICE INTERFACE</div>
         <div className="flex gap-1 items-end">
           <div className="w-1 h-3 bg-jarvis-blue/30" />
           <div className="w-1 h-4 bg-jarvis-blue/30" />
           <div className="w-1 h-2 bg-jarvis-blue/30" />
           <div className="w-1 h-5 bg-jarvis-blue/30" />
         </div>
      </div>
    </div>
  );
}
