import Redis from 'ioredis';

export const generationChannel = 'paperlyai:generation:changed';
let publisher;

// Publish a small change notice so the API can prompt the browser to fetch the latest job.
export function notifyGenerationChanged(id, assessmentId) {
  try {
    if (!publisher) {
      publisher = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
        maxRetriesPerRequest: 1,
        connectTimeout: 3000
      });
      publisher.on('error', () => {});
    }
    return publisher.publish(generationChannel, JSON.stringify({ id, assessmentId })).catch(error => {
      console.error('Generation notification deferred:', error.message);
    });
  } catch (error) {
    console.error('Generation notification deferred:', error.message);
    return Promise.resolve();
  }
}

// Close the shared Redis publisher during shutdown.
export async function closeGenerationPublisher() {
  if (!publisher) return;
  await publisher.quit().catch(() => publisher.disconnect());
  publisher = undefined;
}
