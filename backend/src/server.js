import { createServer } from 'node:http';
import app from './app.js';
import { prisma } from './db/prisma.js';
import { closeRubricProducer } from './queue/rubricQueue.js';
import { closeEvaluationProducer } from './queue/evaluationQueue.js';
import { closeGenerationProducer } from './queue/generationQueue.js';
import { attachGenerationSockets } from './realtime/generationSockets.js';
import { closeGenerationPublisher } from './realtime/generationEvents.js';

const port = process.env.PORT || 3001;
await prisma.$connect();
const server = createServer(app);
const realtime = attachGenerationSockets(server);
server.listen(port, () => console.log('PaperlyAI API listening on port ' + port));

let stopping = false;
// Close the live connection, queue resources and database before exiting.
async function shutdown() {
  if (stopping) return;
  stopping = true;
  await realtime.close();
  await closeGenerationProducer();
  await closeRubricProducer();
  await closeEvaluationProducer();
  await closeGenerationPublisher();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
