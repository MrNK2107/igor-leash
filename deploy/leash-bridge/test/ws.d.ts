// Minimal types for the `ws` server used by ros.test.ts as a stand-in rosbridge (ws ships no
// types and @types/ws is not a dependency; roslib brings ws itself).
declare module 'ws' {
  export interface ServerSocket {
    send(data: string): void;
    on(event: 'message', listener: (data: Buffer) => void): void;
  }
  export class WebSocketServer {
    constructor(options: { host: string; port: number });
    on(event: 'connection', listener: (socket: ServerSocket) => void): void;
    on(event: 'listening', listener: () => void): void;
    address(): { port: number };
    close(callback?: () => void): void;
  }
}
