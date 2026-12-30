import React, { useEffect, useState } from 'react';
import { listSubmissions, getSubmission, saveSubmission, evaluateSubmission, saveEvaluation, downloadFeedback } from '../api.js';
import { useGenerationProgress } from '../hooks/useGenerationProgress.js';
import { useSubmissionUpdates } from '../hooks/useSubmissionUpdates.js';
import ClassDashboard from './ClassDashboard.jsx';

const active = job => job && ['QUEUED', 'RUNNING', 'RETRYING'].includes(job.status);
const emptyAnswers = paper => paper.questions.map(q => ({ questionId: q.id, answer: '' }));
const reviewPayload = review => ({
  feedback: review.feedback,
  questions: review.questions.map(({ questionId, criteria, feedback }) => ({
    questionId, feedback, criteria: criteria.map(({ index, marks, feedback }) => ({ index, marks: Number(marks), feedback }))
  }))
});
const limits = q => q.type === 'MCQ' ? [{ description: 'Correct option', maxMarks: q.marks }] : q.rubricCriteria;

function validReview(review, sub) {
  if (!review || !sub) return false;
  return sub.snapshot.questions.every(q => {
    const row = review.questions.find(r => r.questionId === q.id);
    const answer = sub.answers.find(a => a.questionId === q.id)?.answer;
    const max = limits(q);
    return row && row.criteria.length === max.length && row.criteria.every(c =>
      Number.isSafeInteger(Number(c.marks)) && Number(c.marks) >= 0 && Number(c.marks) <= max[c.index].maxMarks &&
      (answer || Number(c.marks) === 0) &&
      (q.type !== 'MCQ' || Number(c.marks) === (answer === q.answer ? q.marks : 0)));
  });
}

export default function SubmissionsWorkspace({ assessmentId, paper, activeView, publicationBlocked, onDirtyChange }) {
  const [list, setList] = useState([]);
  const [detailOpen, setDetailOpen] = useState(false);
  const [sub, setSub] = useState(null);
  const [newPaper, setNewPaper] = useState(paper);
  const [name, setName] = useState('');
  const [answers, setAnswers] = useState(() => emptyAnswers(paper));
  const [review, setReview] = useState(null);
  const [mode, setMode] = useState('answers');
  const [job, setJob] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  const [progressError, setProgressError] = useState('');
  const running = active(job);
  const finalized = sub?.status === 'FINALIZED';
  const nextReview = list.find(row => row.id !== sub?.id && row.status === 'REVIEW' &&
    !['QUEUED', 'RUNNING', 'RETRYING'].includes(row.job?.status));
  const currentPaper = sub ? sub.snapshot : newPaper;
  const canCreate = !paper.questions.some(q => q.type !== 'MCQ') || Boolean(paper.rubricApprovedAt);

  async function refreshList() {
    try {
      const result = await listSubmissions(assessmentId);
      if (!Array.isArray(result.submissions)) throw new Error('Could not load submissions.');
      setList(result.submissions);
      setListError('');
    } catch (err) { setListError(err.message || 'Could not load submissions.'); }
  }
  useSubmissionUpdates({ assessmentId, active: activeView, onRefresh: refreshList });
  useEffect(() => {
    if (!sub && !dirty) { setNewPaper(paper); setAnswers(emptyAnswers(paper)); }
  }, [paper, sub, dirty]);

  function markDirty() { setDirty(true); onDirtyChange(true); setError(''); }
  function hydrate(next) {
    setSub(next);
    setName(next.studentName);
    setAnswers(next.answers);
    setReview(next.review || next.suggestion);
    setJob(next.jobs?.[0] || null);
    setMode(next.status === 'DRAFT' ? 'answers' : 'review');
    setDirty(false);
    onDirtyChange(false);
    setError('');
    setProgressError('');
  }
  function mayLeave() {
    return !dirty || window.confirm('Discard unsaved submission changes?');
  }
  async function open(id) {
    if (!mayLeave()) return;
    setBusy(true);
    try { hydrate((await getSubmission(id)).submission); setDetailOpen(true); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  function startNew() {
    if (!mayLeave()) return;
    setSub(null); setNewPaper(paper); setName(''); setAnswers(emptyAnswers(paper));
    setReview(null); setJob(null); setMode('answers'); setDirty(false); onDirtyChange(false); setError(''); setDetailOpen(true);
  }

  function backToDashboard() {
    if (!mayLeave()) return;
    setDirty(false); onDirtyChange(false); setDetailOpen(false); setError('');
    setSub(null); setJob(null); setReview(null); setName(''); setMode('answers');
    setAnswers(emptyAnswers(paper)); setNewPaper(paper);
    void refreshList();
  }

  useGenerationProgress({ kind: 'evaluation', jobId: running ? job.id : null,
    onJob: setJob, onError: setProgressError });
  useEffect(() => {
    if (job?.status !== 'COMPLETED' || !sub || job.expectedRevision !== sub.revision) return;
    let cancelled = false;
    getSubmission(sub.id).then(result => {
      if (!cancelled) { hydrate(result.submission); void refreshList(); }
    }).catch(err => { if (!cancelled) setError(err.message || 'Reload the submission to see the evaluation.'); });
    return () => { cancelled = true; };
  }, [job?.status, job?.id, sub?.id, sub?.revision]);

  function changeAnswer(id, answer) {
    setAnswers(items => items.map(a => a.questionId === id ? { ...a, answer } : a));
    markDirty();
  }
  function changeCriterion(id, index, patch) {
    setReview(r => ({ ...r, questions: r.questions.map(q => q.questionId === id ? {
      ...q, criteria: q.criteria.map(c => c.index === index ? { ...c, ...patch } : c)
    } : q) }));
    markDirty();
  }
  function changeQuestionFeedback(id, feedback) {
    setReview(r => ({ ...r, questions: r.questions.map(q => q.questionId === id ? { ...q, feedback } : q) }));
    markDirty();
  }
  function switchMode(next) {
    if (next === mode || !mayLeave()) return;
    if (sub) hydrate(sub);
    setMode(next);
  }
  async function saveAnswers() {
    if (!name.trim() || busy || running) return;
    if (sub?.status === 'REVIEW' && !window.confirm('Saving answers clears the existing evaluation. Continue?')) return;
    setBusy(true); setError('');
    try {
      const result = await saveSubmission(assessmentId, sub?.id, sub?.revision, name, answers,
        { id: newPaper.paperId || newPaper.id, revision: newPaper.revision });
      hydrate(result.submission); void refreshList();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function evaluate() {
    if (!sub || dirty || running || busy) return;
    if (sub.status === 'REVIEW' && !window.confirm('Replace the saved review with a new evaluation?')) return;
    setBusy(true); setError('');
    try { setJob((await evaluateSubmission(sub.id, sub.revision)).job); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function saveReview(finalize) {
    if (!validReview(review, sub) || busy || running) return;
    if (finalize && !window.confirm('Finalize these marks and feedback? Finalized evaluations cannot be edited.')) return;
    setBusy(true); setError('');
    try {
      const result = await saveEvaluation(sub.id, sub.revision, reviewPayload(review), finalize);
      hydrate(result.submission); void refreshList();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function download() {
    setError('');
    try { await downloadFeedback(sub.id); } catch (err) { setError(err.message); }
  }

  const reviewTotal = review?.questions.reduce((total, q) => total + q.criteria.reduce((n, c) => n + (Number(c.marks) || 0), 0), 0);
  return <section className="content-card">
    <div className="card-heading">
      <p className="eyebrow">STUDENT EVALUATION</p>
      <h2 className="section-title">Submissions</h2>
      <p className="muted">Enter responses, review suggested marks and finalize individual feedback.</p>
    </div>
    {!detailOpen && <ClassDashboard assessmentId={assessmentId} paper={paper} blocked={publicationBlocked}
      active={activeView} list={list} listError={listError} onOpen={open} onNew={startNew} onRefresh={refreshList} />}
    {detailOpen && <>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <button className="dashboard-back" type="button" onClick={backToDashboard}>← Class dashboard</button>
      {nextReview && <button className="dashboard-back" type="button" disabled={busy} onClick={() => open(nextReview.id)}>
        Next awaiting review →
      </button>}
    </div>
    <div className="submission-layout">
      <aside className="submission-list">
        <button type="button" className="btn-primary" disabled={busy || !canCreate} onClick={startNew}>New submission</button>
        {!canCreate && <p className="muted">Approve written-question rubrics before adding submissions.</p>}
        {listError && <p className="error" role="alert">{listError}</p>}
        {!list.length && <p className="muted">No saved submissions yet.</p>}
        {list.map(item => <button key={item.id} type="button" disabled={busy}
          className={sub?.id === item.id ? 'submission-link selected' : 'submission-link'} onClick={() => open(item.id)}>
          <strong>{item.studentName}</strong><span>{item.status.toLowerCase()}</span>
        </button>)}
      </aside>
      <div className="submission-detail">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-bold text-slate-950">{sub ? sub.studentName : 'New student submission'}</h3>
          {sub && <span className="status-pill">{sub.status.toLowerCase()}</span>}
        </div>
        {sub && !finalized && <div className="mode-switch">
          <button type="button" onClick={() => switchMode('answers')}>Answers</button>
          {review && <button type="button" onClick={() => switchMode('review')}>Marking review</button>}
        </div>}
        {running && <p className="notice" role="status">Evaluation {job.status.toLowerCase()} · {job.stage}</p>}
        {job?.status === 'FAILED' && <p className="error" role="alert">{job.message || 'Evaluation failed.'}</p>}
        {progressError && <p className="muted" role="status">{progressError}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {mode === 'answers' && !finalized && <fieldset disabled={busy || running || (!sub && !canCreate)}>
          <label className="field">Student name
            <input value={name} maxLength={120} onChange={e => { setName(e.target.value); markDirty(); }} />
          </label>
          {currentPaper.questions.map((q, index) => <div className="submission-question" key={q.id}>
            <h4>Question {index + 1} · {q.marks} marks</h4><p>{q.question}</p>
            <label>Student answer
              {q.type === 'MCQ' ? <select value={answers.find(a => a.questionId === q.id)?.answer || ''}
                onChange={e => changeAnswer(q.id, e.target.value)}>
                <option value="">No answer</option>{q.options.map(o => <option key={o} value={o}>{o}</option>)}
              </select> : <textarea maxLength={12000} value={answers.find(a => a.questionId === q.id)?.answer || ''}
                onChange={e => changeAnswer(q.id, e.target.value)} />}
            </label>
          </div>)}
          <div className="editor-actions">
            <button className="action-primary" type="button" disabled={!name.trim() || (Boolean(sub) && !dirty)}
              onClick={saveAnswers}>Save answers</button>
            {sub && <button type="button" disabled={dirty} onClick={evaluate}>Evaluate answers</button>}
          </div>
        </fieldset>}
        {mode === 'review' && review && sub && <>
          <p className="notice">Score: {reviewTotal} / {sub.snapshot.source.marks}</p>
          <fieldset disabled={busy || running || finalized}>
            {sub.snapshot.questions.map((q, index) => {
              const row = review.questions.find(r => r.questionId === q.id);
              if (!row) return null;
              return <div className="submission-question" key={q.id}>
                <h4>Question {index + 1} · {q.marks} marks</h4>
                <p>{q.question}</p>
                <p className="muted">Student answer: {sub.answers.find(a => a.questionId === q.id)?.answer || 'No answer submitted.'}</p>
                {row.criteria.map(c => <div className="criterion" key={c.index}>
                  <strong>{limits(q)[c.index].description}</strong>
                  <label>Marks out of {limits(q)[c.index].maxMarks}
                    <input type="number" min="0" max={limits(q)[c.index].maxMarks} step="1"
                      disabled={q.type === 'MCQ'} value={c.marks}
                      onChange={e => changeCriterion(q.id, c.index, { marks: e.target.value })} />
                  </label>
                  <label>Criterion feedback
                    <textarea value={c.feedback} onChange={e => changeCriterion(q.id, c.index, { feedback: e.target.value })} />
                  </label>
                </div>)}
                <label>Question feedback
                  <textarea value={row.feedback} onChange={e => changeQuestionFeedback(q.id, e.target.value)} />
                </label>
              </div>;
            })}
            <label>Overall feedback
              <textarea value={review.feedback} onChange={e => { setReview(r => ({ ...r, feedback: e.target.value })); markDirty(); }} />
            </label>
            {!finalized && <div className="editor-actions">
              <button type="button" disabled={!dirty || !validReview(review, sub)} onClick={() => saveReview(false)}>Save review</button>
              <button className="action-primary" type="button" disabled={!validReview(review, sub)} onClick={() => saveReview(true)}>
                Finalize marks
              </button>
            </div>}
          </fieldset>
          {finalized && <button className="btn-primary" type="button" onClick={download}>Download feedback PDF</button>}
          {!finalized && <button type="button" disabled={dirty || running || busy} onClick={evaluate}>Evaluate again</button>}
        </>}
      </div>
    </div>
    </>}
  </section>;
}
