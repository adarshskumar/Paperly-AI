import React, { useEffect, useState } from 'react';
import { apiRequest, generateRubrics } from '../api.js';
import { useGenerationProgress } from '../hooks/useGenerationProgress.js';

const active = job => job && ['QUEUED', 'RUNNING', 'RETRYING'].includes(job.status);
const written = q => q.type === 'SHORT_ANSWER' || q.type === 'LONG_ANSWER';
const fromPaper = paper => paper.questions.filter(written).map(q => ({
  questionId: q.id, criteria: (q.rubricCriteria || []).map(c => ({ ...c }))
}));
const blank = () => ({ description: '', maxMarks: 1, partialCredit: '' });

// Check the same mark totals used by the server before enabling approval.
export function rubricValid(rubrics, questions, approve) {
  return questions.filter(written).every(q => {
    const criteria = rubrics.find(r => r.questionId === q.id)?.criteria || [];
    if (criteria.length > 30 || criteria.some(c => !Number.isSafeInteger(Number(c.maxMarks)) ||
      Number(c.maxMarks) < 1 || Number(c.maxMarks) > q.marks)) return false;
    return !approve || (criteria.length > 0 && criteria.every(c => c.description.trim() && c.partialCredit.trim()) &&
      criteria.reduce((sum, c) => sum + Number(c.maxMarks), 0) === q.marks);
  });
}

export default function RubricEditor({ assessmentId, paper, disabled, dirty, onDirtyChange, onSave }) {
  const [rubrics, setRubrics] = useState(() => fromPaper(paper));
  const [job, setJob] = useState(null);
  const [error, setError] = useState('');
  const [progressError, setProgressError] = useState('');
  const [working, setWorking] = useState(false);
  const eligible = paper.questions.filter(written);
  const running = active(job);
  const currentResult = job?.status === 'COMPLETED' && job.paperId === paper.id &&
    job.expectedRevision === paper.revision && Array.isArray(job.result);
  useGenerationProgress({
    kind: 'rubric', jobId: running ? job.id : null, onJob: setJob, onError: setProgressError
  });

  useEffect(() => {
    if (!assessmentId) return;
    let cancelled = false;
    apiRequest('/assessments/' + assessmentId + '/rubric-jobs/latest')
      .then(({ job: latest }) => {
        if (!cancelled && latest?.paperId === paper.id) setJob(current => current || latest);
      }).catch(() => {});
    return () => { cancelled = true; };
  }, [assessmentId, paper.id]);

  function change(next) {
    setRubrics(next);
    onDirtyChange?.(true);
    setError('');
  }
  function changeCriteria(id, criteria) {
    change(rubrics.map(r => r.questionId === id ? { ...r, criteria } : r));
  }
  async function generate() {
    if (dirty || disabled || running || working) return;
    if (rubrics.some(r => r.criteria.length) && !window.confirm(
      'Generate a new candidate? Existing saved rubrics will remain until you save or approve the candidate.'
    )) return;
    setWorking(true);
    setError('');
    try {
      const result = await generateRubrics(assessmentId, paper.id, paper.revision);
      setJob(result.job);
      setProgressError('');
    } catch (err) { setError(err.message); }
    finally { setWorking(false); }
  }
  function review() {
    if (rubrics.some(r => r.criteria.length) || dirty) {
      if (!window.confirm('Replace the current review with the generated candidate?')) return;
    }
    change(job.result.map(r => ({ ...r, criteria: r.criteria.map(c => ({ ...c })) })));
  }
  async function save(approve) {
    if (!onSave || working || disabled || !rubricValid(rubrics, paper.questions, approve)) return;
    setWorking(true);
    setError('');
    try {
      const payload = rubrics.map(r => ({
        ...r, criteria: r.criteria.map(c => ({ ...c, maxMarks: Number(c.maxMarks) }))
      }));
      await onSave(paper.id, paper.revision, payload, approve);
      onDirtyChange?.(false);
    } catch (err) { setError(err.message || 'Could not save rubrics.'); }
    finally { setWorking(false); }
  }
  function discard() {
    setRubrics(fromPaper(paper));
    onDirtyChange?.(false);
    setError('');
  }
  const validDraft = rubricValid(rubrics, paper.questions, false);
  const validApproval = rubricValid(rubrics, paper.questions, true);

  return (
    <section className="rubric-editor" aria-label="Marking rubrics">
      <h3>Marking rubrics</h3>
      {!eligible.length ? <p>No written questions require rubrics.</p> : <>
        <p>{paper.rubricApprovedAt ? 'Approved for teacher PDF.' : 'Rubrics require teacher approval.'}</p>
        <button className="action-primary" type="button" disabled={disabled || dirty || running || working || !assessmentId} onClick={generate}>
          Generate Rubrics
        </button>
        {running && <p role="status">Rubric generation · {job.status.toLowerCase()} · {job.stage}</p>}
        {job?.status === 'FAILED' && <p className="error" role="alert">{job.message || 'Rubric generation failed.'}</p>}
        {progressError && <p role="status">{progressError}</p>}
        {currentResult && <button type="button" disabled={disabled || working} onClick={review}>Review generated rubrics</button>}
        <fieldset disabled={disabled || working}>
          {eligible.map(q => {
            const criteria = rubrics.find(r => r.questionId === q.id)?.criteria || [];
            const allocated = criteria.reduce((sum, c) => sum + (Number(c.maxMarks) || 0), 0);
            return <section className="question-editor" key={q.id}>
              <h4>Question {q.position} · {q.marks} marks</h4>
              <p>{q.question}</p>
              <p>Allocated {allocated} · Remaining {q.marks - allocated}</p>
              {criteria.map((c, index) => <div className="criterion" key={index}>
                <label>Criterion description
                  <textarea value={c.description} onChange={e => changeCriteria(q.id, criteria.map((v, i) =>
                    i === index ? { ...v, description: e.target.value } : v))} />
                </label>
                <label>Maximum marks
                  <input type="number" min="1" max={q.marks} step="1" value={c.maxMarks}
                    onChange={e => changeCriteria(q.id, criteria.map((v, i) =>
                      i === index ? { ...v, maxMarks: e.target.value } : v))} />
                </label>
                <label>Partial-credit guidance
                  <textarea value={c.partialCredit} onChange={e => changeCriteria(q.id, criteria.map((v, i) =>
                    i === index ? { ...v, partialCredit: e.target.value } : v))} />
                </label>
                <button type="button" onClick={() => changeCriteria(q.id, criteria.filter((_, i) => i !== index))}>Remove criterion</button>
              </div>)}
              <button type="button" disabled={criteria.length >= 30} onClick={() => changeCriteria(q.id, [...criteria, blank()])}>
                Add criterion
              </button>
            </section>;
          })}
          {!validApproval && <p>Approval requires complete guidance and exact marks for every written question.</p>}
          <div className="editor-actions">
            <button type="button" disabled={!dirty || !validDraft} onClick={() => save(false)}>Save rubric draft</button>
            <button className="action-primary" type="button" disabled={!validApproval || (!dirty && Boolean(paper.rubricApprovedAt))} onClick={() => save(true)}>Approve All Rubrics</button>
            <button type="button" disabled={!dirty} onClick={discard}>Discard rubric edits</button>
          </div>
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
      </>}
    </section>
  );
}
