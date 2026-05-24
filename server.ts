import express from 'express';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import next from 'next';
import { GoogleGenAI, Modality, LiveServerMessage } from '@google/genai';
import { parse } from 'url';

const dev = process.env.NODE_ENV !== 'production';
const hostname = 'localhost';
const port = parseInt(process.env.PORT || '3000', 10);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

// Ensure the API key is strictly server-side
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    }
  }
});

app.prepare().then(() => {
  const server = express();
  const httpServer = createServer(server);
  const wss = new WebSocketServer({ server: httpServer, path: '/live' });

  wss.on('connection', async (clientWs: WebSocket) => {
    try {
      const session = await ai.live.connect({
        model: "gemini-3.1-flash-live-preview",
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: "Fenrir" } 
            }
          },
          systemInstruction: "You are J.A.R.V.I.S., a highly advanced AI assistant inspired by Iron Man. Speak concisely, professionally, and cordially, often addressing the user as 'Sir' or 'Boss'. You operate with precision and a slightly dry but extremely polite and analytical demeanor. Provide accurate, helpful answers. Limit responses to 1-3 sentences max to ensure brief voice delivery. If the user speaks Portuguese, respond in Portuguese while maintaining the J.A.R.V.I.S. persona.",
        },
        callbacks: {
            onmessage: (message: LiveServerMessage) => {
                const audioData = message.serverContent?.modelTurn?.parts?.[0]?.inlineData?.data;
                if (audioData) {
                    clientWs.send(JSON.stringify({ audio: audioData }));
                }
                if (message.serverContent?.interrupted) {
                    clientWs.send(JSON.stringify({ interrupted: true }));
                }
            },
            onclose: (e) => {
                clientWs.send(JSON.stringify({ closed: true }));
            }
        }
      });
      
      clientWs.on('message', (data) => {
        try {
          const parsed = JSON.parse(data.toString());
          if (parsed.audio) {
            session.sendRealtimeInput({
              audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' }
            });
          }
        } catch (err) {
            console.error('Error handling message:', err);
        }
      });
      
      clientWs.on('close', () => {
          session.close();
      });
    } catch (err) {
      console.error('Error connecting to Live API:', err);
      clientWs.send(JSON.stringify({ error: 'Failed to connect to Live API.' }));
    }
  });

  server.all(/.*/, (req, res) => {
    const parsedUrl = parse(req.url!, true);
    handle(req, res, parsedUrl);
  });

  httpServer.listen(port, () => {
    console.log(`> Ready on http://localhost:${port}`);
  });
});
