import { Queue } from 'bullmq';
import Redis from 'ioredis';

// This is where the Redis connection and BullMQ queue are defined.
export const queueName = process.env.GENERATION_QUEUE_NAME || 'paperly-generation';
export const activeStatuses = ['QUEUED', 'RUNNING', 'RETRYING'];

// Create a Redis connection with settings suited to the producer or worker.
export function redisConnection(worker = false) {
  return new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
    maxRetriesPerRequest: worker ? null : 1,
    enableOfflineQueue: worker,
    connectTimeout: 3000
  });
}

// Create the BullMQ queue and its Redis connection with a cleanup function.
export function createGenerationQueue() {
  const connection = redisConnection();
  connection.on('error', () => {});
  const queue = new Queue(queueName, { connection });
  queue.on('error', error => console.error('Generation queue:', error.message));
  return {
    queue,
    // Release the queue and Redis connection when the producer stops.
    async close() { await queue.close(); await connection.quit().catch(() => connection.disconnect()); }
  };
}

// Submit a generation job with bounded retries and retention settings.
export function enqueueGeneration(queue, id) {
  return queue.add('generate', { id }, {
    jobId: id,
    attempts: 3,
    backoff: { type: 'exponential', delay: 2000 },
    removeOnComplete: { age: 86400, count: 1000 },
    removeOnFail: { age: 604800, count: 1000 }
  });
}

let producer;
// Reuse the queue producer instead of opening a connection for every request.
export function generationProducer() {
  return producer ??= createGenerationQueue();
}
// Close the shared queue producer and its Redis connection.
export async function closeGenerationProducer() {
  if (producer) await producer.close();
}
