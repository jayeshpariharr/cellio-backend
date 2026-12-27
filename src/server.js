import http from 'node:http';
import { createCellioBackend } from './app.js';

const PORT = Number(process.env.PORT) || 4000;
const { handler } = createCellioBackend();

const server = http.createServer(handler);
server.listen(PORT, () => {
  console.log(`Cellio Backend API listening on http://localhost:${PORT}/api/v1/health`);
});
