import Redis from 'ioredis';

export const generationChannel = 'paperlyai:generation:changed';
export const submissionChannel = 'paperlyai:submissions:changed';
let publisher;

// Publish a small change notice so the API can prompt the browser to fetch the latest job.
function publishChange(channel, payload) {
  try {
    if (!publisher) {
      publisher = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
        maxRetriesPerRequest: 1,
        connectTimeout: 3000
      });
      publisher.on('error', () => {});
    }
    return publisher.publish(channel, JSON.stringify(payload)).catch(error => {
      console.error('Generation notification deferred:', error.message);
    });
  } catch (error) {
    console.error('Generation notification deferred:', error.message);
    return Promise.resolve();
  }
}

export function notifyGenerationChanged(id, assessmentId) {
  return publishChange(generationChannel, { id, assessmentId });
}

export function notifySubmissionChanged(assessmentId) {
  return publishChange(submissionChannel, { assessmentId });
}

// Close the shared Redis publisher during shutdown.
export async function closeGenerationPublisher() {
  if (!publisher) return;
  await publisher.quit().catch(() => publisher.disconnect());
  publisher = undefined;
}
