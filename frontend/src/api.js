// Send a JSON request to the API and return the response or report an error.
export async function apiRequest(path, options = {}) {
  const response = await fetch('/api' + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers }
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'The server could not complete the request.');
  return data;
}

// Create a draft when no ID exists or update the existing draft.
export function saveDraft(assessment, id) {
  return apiRequest('/assessments' + (id ? '/' + id : ''), {
    method: id ? 'PUT' : 'POST',
    body: JSON.stringify(assessment)
  });
}

// Request background generation, including the current paper revision when replacing it.
export function generatePaper(id, replacePaperId, replaceRevision) {
  return apiRequest('/assessments/' + id + '/generate', {
    method: 'POST',
    body: JSON.stringify({ replacePaperId, replaceRevision })
  });
}

// Submit edited questions with the paper revision to detect conflicting changes.
export function savePaperEdits(assessmentId, paperId, revision, questions) {
  return apiRequest('/assessments/' + assessmentId + '/paper', {
    method: 'PUT',
    body: JSON.stringify({ paperId, revision, questions })
  });
}

// Fetch the current status of a generation job.
export function getGenerationJob(id) {
  return apiRequest('/generation-jobs/' + id);
}

// Find the latest generation job when reopening an assessment.
export function getLatestGeneration(assessmentId) {
  return apiRequest('/assessments/' + assessmentId + '/generation-jobs/latest');
}
