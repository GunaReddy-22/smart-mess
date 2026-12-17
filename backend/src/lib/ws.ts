import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';

let wss: WebSocketServer | null = null;

export function attachLiveHeadcountWs(server: http.Server): void {
  wss = new WebSocketServer({ server, path: '/ws/live-headcount' });

  wss.on('connection', (socket) => {
    socket.send(
      JSON.stringify({
        type: 'CONNECTED',
        timestamp: new Date().toISOString(),
      })
    );
  });
}

export function broadcastHeadcountEvent(payload: {
  type: 'ENTRY_RECORDED' | 'CONFIG_UPDATED';
  messId?: string;
  mealType?: string;
  rollNumber?: string;
  studentName?: string;
  manualOverride?: boolean;
  scannedAt?: string;
}): void {
  if (!wss) return;
  const serialized = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
  }
}
