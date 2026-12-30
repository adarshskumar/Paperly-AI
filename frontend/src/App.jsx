import React, { useEffect, useState } from 'react';
import { validateAssessment } from './validation.js';
import { apiRequest, saveDraft, generatePaper, savePaperEdits, saveRubrics, getLatestGeneration } from './api.js';
import QuestionPaper from './components/QuestionPaper.jsx';
import { useGenerationProgress } from './hooks/useGenerationProgress.js';

const fields = [
  { name: 'subject', label: 'Subject', placeholder: 'e.g. Science' },
  { name: 'grade', label: 'Grade', placeholder: 'e.g. Grade 8' },
  { name: 'topic', label: 'Topic', placeholder: 'e.g. Photosynthesis' },
  { name: 'marks', label: 'Total marks', placeholder: 'e.g. 40', type: 'number' }
];
const activeStatuses = ['QUEUED', 'RUNNING', 'RETRYING'];
const stageLabels = {
  waiting: 'Waiting for a worker',
  generating: 'Generating questions',
  validating: 'Validating questions',
  saving: 'Saving the paper'
};
const emptyForm = { subject: '', grade: '', topic: '', marks: '' };

// Coordinate the assessment form, saved drafts and generation status.
export default function App({ socketFactory } = {}) {
  // handle assessment form, saved drafts and user interactions
  const [form, setForm] = useState(emptyForm); // form -- holds the current input values. setForm updates them
  const [errors, setErrors] = useState({});
  const [drafts, setDrafts] = useState([]);
  const [draftId, setDraftId] = useState(null);
  const [message, setMessage] = useState('');
  const [requestError, setRequestError] = useState('');
  const [listError, setListError] = useState('');
  const [busy, setBusy] = useState(false);
  const [paper, setPaper] = useState(null);
  const [paperDirty, setPaperDirty] = useState(false);
  const [rubricDirty, setRubricDirty] = useState(false);
  const [dirty, setDirty] = useState(true);
  const [job, setJob] = useState(null);
  const [pollError, setPollError] = useState('');
  const jobActive = Boolean(job && job.assessmentId === draftId && activeStatuses.includes(job.status));

  // Reload the saved draft list from the API.
  async function refreshDrafts() {
    try {
      const data = await apiRequest('/assessments');
      setDrafts(data.drafts);
      setListError('');
    } catch {
      setListError('Could not load drafts. Check the API and database connection.');
    }
  }

  // Load saved drafts and reopen the assessment identified in the URL.
  useEffect(() => {
    void refreshDrafts();
    const id = new URL(window.location.href).searchParams.get('assessment');
    if (id) void openDraft(id);
  }, []);

  // Recover the latest generation job when the selected assessment changes.
  useEffect(() => {
    if (!draftId) return;
    let cancelled = false;
    let timer;
    let delay = 2000;
    // Restore the latest generation status when an assessment is opened.
    async function recover() {
      try {
        const { job: latest } = await getLatestGeneration(draftId);
        if (cancelled) return;
        setJob(current => current?.assessmentId === draftId ? current : latest);
        setPollError('');
      } catch {
        if (cancelled) return;
        setPollError('Could not check generation status. Retrying.');
        timer = window.setTimeout(recover, delay);
        delay = Math.min(delay * 2, 15000);
      }
    }
    void recover();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [draftId]);

  const live = useGenerationProgress({
    jobId: jobActive ? job.id : null,
    socketFactory,
    onJob: setJob,
    onError: setPollError,
    onPaper: nextPaper => {
      setPaper(nextPaper);
      setPaperDirty(false);
      setMessage('Question paper generated and saved.');
    }
  });

  // Keep the selected assessment in the URL so it can be reopened.
  function selectInUrl(id) {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('assessment', id);
    else url.searchParams.delete('assessment');
    window.history.replaceState(null, '', url);
  }

  // Register a warning while paper edits are unsaved.
  useEffect(() => {
    if (!paperDirty && !rubricDirty) return;
    // Warn before leaving the page with unsaved paper edits.
    function warn(event) { event.preventDefault(); event.returnValue = ''; }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [paperDirty, rubricDirty]);

  // Ask for confirmation before losing unsaved question edits.
  function canDiscardPaper() {
    return !(paperDirty || rubricDirty) || window.confirm('Discard unsaved question or rubric edits?');
  }

  // Save the edited questions and replace the local paper with the saved revision.
  async function saveQuestionEdits(paperId, revision, questions) {
    setBusy(true);
    try {
      const result = await savePaperEdits(draftId, paperId, revision, questions);
      setPaper(result.paper);
      setPaperDirty(false);
      setMessage('Question paper saved.');
    } finally {
      setBusy(false);
    }
  }

  async function saveRubricEdits(paperId, revision, rubrics, approve) {
    setBusy(true);
    try {
      const result = await saveRubrics(draftId, paperId, revision, rubrics, approve);
      setPaper(result.paper);
      setRubricDirty(false);
      setMessage(approve ? 'Rubrics approved.' : 'Rubric draft saved.');
    } finally {
      setBusy(false);
    }
  }

  // Update the form value and mark the draft as changed.
  function updateField(event) {
    const { name, value } = event.target;
    setForm(current => ({ ...current, [name]: value }));
    setErrors(current => ({ ...current, [name]: undefined }));
    setMessage('');
    setRequestError('');
    setDirty(true);
  }

  // Validate the form and create or update the assessment draft.
  async function handleSubmit(event) {
    event.preventDefault();
    const assessment = {
      subject: form.subject.trim(),
      grade: form.grade.trim(),
      topic: form.topic.trim(),
      marks: form.marks === '' ? null : Number(form.marks)
    };
    const nextErrors = validateAssessment(assessment);
    setErrors(nextErrors);
    setMessage('');
    setRequestError('');
    if (Object.keys(nextErrors).length) return;

    setBusy(true);
    try {
      const { draft } = await saveDraft(assessment, draftId); // calls API helper to save the assessment
      setDraftId(draft.id);
      selectInUrl(draft.id);
      setDirty(false);
      setMessage('Draft saved.');
      await refreshDrafts();
    } catch (error) {
      setRequestError(error.message || 'Could not save the draft.');
    } finally {
      setBusy(false);
    }
  }

  // Load a saved draft and its paper into the editor.
  async function openDraft(id) {
    if (!canDiscardPaper()) return;
    setBusy(true);
    setRequestError('');
    setMessage('');
    try {
      const { draft } = await apiRequest('/assessments/' + id);
      setForm({ subject: draft.subject, grade: draft.grade, topic: draft.topic, marks: String(draft.marks) });
      setDraftId(draft.id);
      selectInUrl(draft.id);
      setJob(null);
      setPollError('');
      setPaper(draft.paper);
      setPaperDirty(false);
      setRubricDirty(false);
      setDirty(false);
      setErrors({});
      setMessage('Draft opened.');
    } catch (error) {
      setRequestError(error.message || 'Could not open the draft.');
    } finally {
      setBusy(false);
    }
  }

  // Queue generation for the saved draft, confirming before replacing a paper.
  async function handleGenerate() {
    if (!draftId || dirty || busy || jobActive) return;
    if (paper && !window.confirm(paperDirty
      ? 'Replace the paper and discard unsaved question edits?'
      : 'Replace the existing question paper?')) return;
    setBusy(true);
    setMessage('');
    setRequestError('');
    try {
      const result = await generatePaper(draftId, paper?.id, paper?.revision);
      setJob(result.job);
      setPollError('');
      setMessage('Generation queued.');
    } catch (error) {
      setRequestError(error.message || 'Could not generate the paper.');
    } finally {
      setBusy(false);
    }
  }

  // Clear the editor to start a new assessment.
  function newDraft() {
    if (!canDiscardPaper()) return;
    setPaperDirty(false);
    setRubricDirty(false);
    setForm(emptyForm);
    setDraftId(null);
    selectInUrl(null);
    setJob(null);
    setPollError('');
    setPaper(null);
    setDirty(true);
    setErrors({});
    setMessage('');
    setRequestError('');
  }

  return (
    <main className="workspace">
      <header>
        <p className="eyebrow">PAPERLY AI</p>
        <h1>{draftId ? 'Edit assessment draft' : 'Create an assessment'}</h1>
        <p className="intro">Save the essentials for your question paper.</p>
      </header>
      <form onSubmit={handleSubmit} noValidate>
        {fields.map(({ name, label, placeholder, type = 'text' }) => (
          <div className="field" key={name}>
            <label htmlFor={name}>{label}</label>
            <input id={name} name={name} type={type} placeholder={placeholder}
              value={form[name]} onChange={updateField} disabled={busy || jobActive}
              aria-invalid={Boolean(errors[name])}
              aria-describedby={errors[name] ? name + '-error' : undefined}
              {...(type === 'number' ? { min: 1, max: 1000, step: 1 } : {})} />
            {errors[name] && <span className="error" id={name + '-error'}>{errors[name]}</span>}
          </div>
        ))}
        <button type="submit" disabled={busy || jobActive}>{busy ? 'Working…' : draftId ? 'Update draft' : 'Save draft'}</button>
        {message && <p role="status">{message}</p>}
        {requestError && <p className="error" role="alert">{requestError}</p>}
      </form>
      {draftId && (
        <section className="preview">
          <button type="button" disabled={busy || dirty || jobActive || rubricDirty} onClick={handleGenerate}>
            {paper ? 'Regenerate questions' : 'Generate questions'}
          </button>
          {dirty && <p>Save your changes before generating.</p>}
          {job?.assessmentId === draftId && (
            <p role="status">
              {job.status === 'FAILED' ? 'Generation failed. ' + (job.message || 'Please try again.')
                : job.status === 'COMPLETED' ? 'Generation completed.'
                : job.status === 'RETRYING' ? 'Retrying generation. ' + (job.message || '')
                : stageLabels[job.stage] || job.status}
            </p>
          )}
          {jobActive && <p className="connection-status">{live ? 'Live updates' : 'Checking for updates'}</p>}
          {job && <GenerationTimeline job={job} />}
          {pollError && <p className="error" role="alert">{pollError}</p>}
        </section>
      )}
      {paper && <QuestionPaper key={paper.id + ':' + paper.revision} assessmentId={draftId} paper={paper} draft={form}
        busy={busy || jobActive} rubricDirty={rubricDirty} onRubricDirtyChange={setRubricDirty}
        onRubricSave={saveRubricEdits} onDirtyChange={setPaperDirty} onSave={saveQuestionEdits} />}
      <section className="preview">
        <h2>Saved drafts</h2>
        <button type="button" disabled={busy} onClick={newDraft}>New draft</button>
        {listError && <p className="error" role="alert">{listError}</p>}
        <button type="button" disabled={busy} onClick={refreshDrafts}>Refresh list</button>
        {!listError && drafts.length === 0 && <p>No drafts saved yet.</p>}
        <ul>
          {drafts.map(draft => (
            <li key={draft.id}>
              <button type="button" disabled={busy} onClick={() => openDraft(draft.id)}>
                {draft.subject} · {draft.grade} · {draft.topic}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

// Show which generation stages are finished, current or upcoming.
function GenerationTimeline({ job }) {
  const stages = ['waiting', 'generating', 'validating', 'saving', 'completed'];
  const labels = ['Queued', 'Generate questions', 'Validate questions', 'Save paper', 'Paper ready'];
  const current = stages.indexOf(job.stage);
  if (job.status === 'FAILED') return null;
  return (
    <ol className="generation-timeline" aria-label="Generation progress">
      {stages.map((stage, index) => {
        const state = job.status === 'COMPLETED' || index < current ? 'done' : index === current ? 'current' : 'upcoming';
        return <li key={stage} className={state} aria-current={state === 'current' ? 'step' : undefined}>
          <span aria-hidden="true">{state === 'done' ? '✓' : state === 'current' ? '●' : '○'}</span> {labels[index]}
        </li>;
      })}
    </ol>
  );
}
