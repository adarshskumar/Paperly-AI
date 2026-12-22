import app from './app.js';
import { prisma } from './db/prisma.js';

const port = process.env.PORT || 3001;
await prisma.$connect();
const server = app.listen(port, () => {
  console.log('PaperlyAI API listening on port ' + port);
});

async function shutdown() {
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
