// sends requests to Express
export async function apiRequest(path, options = {}) {
  const response = await fetch('/api' + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers }
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'The server could not complete the request.');
  return data;
}

// 2 things happens here: Creating a draft When there is no ID and Updating a draft when an ID exists
export function saveDraft(assessment, id) {
  return apiRequest('/assessments' + (id ? '/' + id : ''), {
    method: id ? 'PUT' : 'POST',
    body: JSON.stringify(assessment)
  });
}

export function generatePaper(id, replacePaperId, replaceRevision) {
  return apiRequest('/assessments/' + id + '/generate', {
    method: 'POST',
    body: JSON.stringify({ replacePaperId, replaceRevision })
  });
}

export function savePaperEdits(assessmentId, paperId, revision, questions) {
  return apiRequest('/assessments/' + assessmentId + '/paper', {
    method: 'PUT',
    body: JSON.stringify({ paperId, revision, questions })
  });
}
