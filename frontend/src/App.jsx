import React, { useEffect, useState } from 'react';
import { validateAssessment } from './validation.js';
import { apiRequest, saveDraft, generatePaper, savePaperEdits, saveRubrics, getLatestGeneration } from './api.js';
import QuestionPaper from './components/QuestionPaper.jsx';
import TeachingLibrary from './components/TeachingLibrary.jsx';
import WorkspaceSidebar from './components/WorkspaceSidebar.jsx';
import SubmissionsWorkspace from './components/SubmissionsWorkspace.jsx';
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
  const [view, setView] = useState('overview');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [paperDirty, setPaperDirty] = useState(false);
  const [rubricDirty, setRubricDirty] = useState(false);
  const [submissionDirty, setSubmissionDirty] = useState(false);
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
      setView('questions');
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
    if (!paperDirty && !rubricDirty && !submissionDirty && !(dirty && Object.values(form).some(Boolean))) return;
    // Warn before leaving the page with unsaved paper edits.
    function warn(event) { event.preventDefault(); event.returnValue = ''; }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [paperDirty, rubricDirty, submissionDirty, dirty, form]);

  // Ask for confirmation before losing unsaved question edits.
  function canDiscardPaper() {
    const unsaved = paperDirty || rubricDirty || submissionDirty || (dirty && Object.values(form).some(Boolean));
    return !unsaved || window.confirm('Discard unsaved assessment, question, rubric or submission edits?');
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
      setView(draft.paper ? 'questions' : 'overview');
      setLibraryOpen(false);
      setPaperDirty(false);
      setRubricDirty(false);
      setSubmissionDirty(false);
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
    setSubmissionDirty(false);
    setLibraryOpen(false);
    setForm(emptyForm);
    setDraftId(null);
    selectInUrl(null);
    setJob(null);
    setPollError('');
    setPaper(null);
    setView('overview');
    setDirty(true);
    setErrors({});
    setMessage('');
    setRequestError('');
  }

  const sections = [
    { id: 'overview', label: 'Overview' },
    { id: 'questions', label: 'Questions' },
    { id: 'rubrics', label: 'Rubrics' },
    { id: 'export', label: 'PDF exports' },
    { id: 'submissions', label: 'Submissions' }
  ];

  return (
    <div className="workspace-shell">
      <WorkspaceSidebar drafts={drafts} selectedId={draftId} error={listError}
        busy={busy} onNew={newDraft} onOpen={openDraft} onRefresh={refreshDrafts}
        onLibrary={() => setLibraryOpen(true)} libraryActive={libraryOpen} />
      <main className="workspace-main">
        {libraryOpen && <div className="workspace-content"><TeachingLibrary onBack={() => setLibraryOpen(false)} /></div>}
        <div hidden={libraryOpen} className="workspace-content">
          <header className="workspace-header">
            <p className="eyebrow">TEACHER WORKSPACE</p>
            <h1>{draftId ? (form.topic || 'Assessment workspace') : 'Create an assessment'}</h1>
            <p className="header-description">{draftId
              ? [form.subject, form.grade].filter(Boolean).join(' · ') || 'Assessment workspace'
              : 'Set up an assessment, generate questions and prepare classroom materials.'}</p>
          </header>
          <nav className="workspace-tabs" aria-label="Assessment sections">
            {sections.map(section => (
              <button key={section.id} type="button" aria-current={view === section.id ? 'page' : undefined}
                disabled={section.id !== 'overview' && !paper} onClick={() => setView(section.id)}>
                {section.label}{section.id === 'questions' && paper && paper.questions.length > 0
                  ? <span className="tab-count">{paper.questions.length}</span> : null}
                {((section.id === 'questions' && paperDirty) || (section.id === 'rubrics' && rubricDirty) || (section.id === 'submissions' && submissionDirty))
                  && <span className="unsaved-dot" aria-label="Unsaved changes" />}
              </button>
            ))}
          </nav>
          <section hidden={view !== 'overview'} className="content-card">
            <div className="card-heading">
              <p className="eyebrow">ASSESSMENT DETAILS</p>
              <h2 className="section-title">Assessment setup</h2>
              <p className="muted">Define the context and marks for your question paper.</p>
            </div>
            <form onSubmit={handleSubmit} noValidate>
              <div className="form-grid">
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
              </div>
              <div className="form-actions">
                <button className="btn-primary" type="submit" disabled={busy || jobActive}>
                  {busy ? 'Working…' : draftId ? 'Update draft' : 'Save draft'}
                </button>
              </div>
              {message && <p className="notice" role="status">{message}</p>}
              {requestError && <p className="error" role="alert">{requestError}</p>}
            </form>
          </section>
          {draftId && <section hidden={view !== 'overview'} className="content-card generation-card">
            <div className="card-heading">
              <p className="eyebrow">QUESTION GENERATION</p>
              <h2 className="section-title">Generate your paper</h2>
              <p className="muted">Create a question set from the saved assessment details.</p>
            </div>
            <button className="btn-primary" type="button" disabled={busy || dirty || jobActive || rubricDirty}
              onClick={handleGenerate}>{paper ? 'Regenerate questions' : 'Generate questions'}</button>
            {dirty && <p className="muted">Save your changes before generating.</p>}
            {job?.assessmentId === draftId && <p className="notice" role="status">
              {job.status === 'FAILED' ? 'Generation failed. ' + (job.message || 'Please try again.')
                : job.status === 'COMPLETED' ? 'Generation completed.'
                : job.status === 'RETRYING' ? 'Retrying generation. ' + (job.message || '')
                : stageLabels[job.stage] || job.status}
            </p>}
            {jobActive && <p className="muted">{live ? 'Live updates' : 'Checking for updates'}</p>}
            {job && <GenerationTimeline job={job} />}
            {pollError && <p className="error" role="alert">{pollError}</p>}
          </section>}
          {paper ? <QuestionPaper key={paper.id + ':' + paper.revision} assessmentId={draftId}
            view={view === 'submissions' ? 'overview' : view} paper={paper} draft={form} busy={busy || jobActive} rubricDirty={rubricDirty}
            onRubricDirtyChange={setRubricDirty} onRubricSave={saveRubricEdits}
            onDirtyChange={setPaperDirty} onSave={saveQuestionEdits} />
            : view === 'overview' && !draftId ? <div className="empty-hint">
              <strong>What happens next?</strong>
              <p>Save the assessment, generate questions, then review rubrics and download PDFs.</p>
            </div> : null}
          {paper && draftId && <div hidden={view !== 'submissions'}>
            <SubmissionsWorkspace key={draftId} assessmentId={draftId} paper={paper} activeView={view === 'submissions'}
              publicationBlocked={paperDirty || rubricDirty || jobActive || dirty}
              onDirtyChange={setSubmissionDirty} />
          </div>}
        </div>
      </main>
    </div>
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
