import React, { useState } from 'react';
import { paperErrors, questionPayload } from '../paperValidation.js';

let nextKey = 0;
// Copy a question and assign a stable key for the editor.
function editable(item) {
  return { ...item, options: [...item.options], key: 'item-' + nextKey++ };
}

// Create an empty question for the teacher to fill in.
function blankQuestion() {
  return editable({ question: '', type: 'SHORT_ANSWER', difficulty: 'MEDIUM', marks: 1, answer: '', options: [] });
}

// Display and edit the questions, answers and marks for a saved paper.
export default function QuestionPaper({ paper, draft, busy, onDirtyChange, onSave }) {
  const [items, setItems] = useState(() => paper.questions.map(editable));
  const [showAnswers, setShowAnswers] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const payload = questionPayload(items);
  const errors = paperErrors(payload, paper.source.marks);
  const total = payload.reduce((sum, item) => sum + (Number.isFinite(item.marks) ? item.marks : 0), 0);
  const stale = ['subject', 'grade', 'topic', 'marks'].some(
    field => String(paper.source[field]) !== String(draft[field]).trim()
  );

  // Apply editor changes and mark the paper as unsaved.
  function change(next) {
    setItems(next);
    setDirty(true);
    onDirtyChange(true);
    setMessage('');
    setError('');
  }

  // Apply a change to one question in the editor.
  function update(index, patch) {
    change(items.map((item, i) => i === index ? { ...item, ...patch } : item));
  }

  // Adjust answer options when the question type changes.
  function changeType(index, type) {
    const item = items[index];
    if (type === 'MCQ') update(index, { type, options: ['', '', '', ''], answer: '' });
    else update(index, { type, options: [], answer: item.type === 'MCQ' ? '' : item.answer });
  }

  // Update an MCQ option and keep its selected answer in sync.
  function changeOption(index, optionIndex, value) {
    const item = items[index];
    const options = item.options.map((option, i) => i === optionIndex ? value : option);
    const answer = item.answer && item.answer === item.options[optionIndex] ? value : item.answer;
    update(index, { options, answer });
  }

  // Move a question to the adjacent position.
  function move(index, offset) {
    const next = [...items];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    change(next);
  }

  // Restore the last saved questions and clear the unsaved state.
  function discard() {
    setItems(paper.questions.map(editable));
    setDirty(false);
    onDirtyChange(false);
    setError('');
    setMessage('Changes discarded.');
  }

  // Submit valid question edits and retain them if saving fails.
  async function save() {
    if (errors.length || busy) return;
    setError('');
    try {
      await onSave(paper.id, paper.revision, payload);
      setDirty(false);
      onDirtyChange(false);
    } catch (err) {
      setError(err.message || 'Could not save changes.');
    }
  }

  return (
    <section className="preview paper-editor">
      <h2>Question paper</h2>
      <p>{paper.source.subject} · {paper.source.grade} · {paper.source.topic}</p>
      <p>Marks {total} / {paper.source.marks} · Remaining {paper.source.marks - total}</p>
      {stale && <p className="error">This paper uses earlier assessment details. Generate a new paper to update it.</p>}
      <label className="answer-toggle">
        <input type="checkbox" checked={showAnswers} onChange={event => setShowAnswers(event.target.checked)} />
        Show answers
      </label>
      <fieldset disabled={busy}>
        {items.map((item, index) => (
          <section className="question-editor" key={item.key}>
            <h3>Question {index + 1}</h3>
            <label>Question text
              <textarea value={item.question} onChange={event => update(index, { question: event.target.value })} />
            </label>
            <label>Type
              <select value={item.type} onChange={event => changeType(index, event.target.value)}>
                <option value="MCQ">Multiple choice</option>
                <option value="SHORT_ANSWER">Short answer</option>
                <option value="LONG_ANSWER">Long answer</option>
              </select>
            </label>
            <label>Difficulty
              <select value={item.difficulty} onChange={event => update(index, { difficulty: event.target.value })}>
                {['EASY', 'MEDIUM', 'HARD'].map(value => <option key={value}>{value}</option>)}
              </select>
            </label>
            <label>Marks
              <input type="number" min="1" step="1" value={item.marks}
                onChange={event => update(index, { marks: event.target.value })} />
            </label>
            {item.type === 'MCQ' && item.options.map((option, optionIndex) => (
              <label key={optionIndex}>Option {String.fromCharCode(65 + optionIndex)}
                <input value={option} onChange={event => changeOption(index, optionIndex, event.target.value)} />
              </label>
            ))}
            {showAnswers && (item.type === 'MCQ' ? (
              <label>Correct answer
                <select value={item.answer ? String(item.options.indexOf(item.answer)) : ''}
                  onChange={event => update(index, { answer: event.target.value === '' ? '' : item.options[Number(event.target.value)] })}>
                  <option value="">Select an option</option>
                  {item.options.map((option, i) => <option key={i} value={String(i)}>{String.fromCharCode(65 + i)}. {option}</option>)}
                </select>
              </label>
            ) : (
              <label>Answer key
                <textarea value={item.answer} onChange={event => update(index, { answer: event.target.value })} />
              </label>
            ))}
            <div className="editor-actions">
              <button type="button" disabled={index === 0} onClick={() => move(index, -1)}>Move up</button>
              <button type="button" disabled={index === items.length - 1} onClick={() => move(index, 1)}>Move down</button>
              <button type="button" onClick={() => change(items.filter((_, i) => i !== index))}>Remove</button>
            </div>
          </section>
        ))}
        <button type="button" disabled={items.length >= 30} onClick={() => change([...items, blankQuestion()])}>Add question</button>
        <div className="editor-actions">
          <button type="button" disabled={!dirty || errors.length > 0} onClick={save}>Save changes</button>
          <button type="button" disabled={!dirty} onClick={discard}>Discard changes</button>
        </div>
      </fieldset>
      {dirty && errors.length > 0 && <ul className="error" aria-live="polite">{errors.map((text, i) => <li key={i}>{text}</li>)}</ul>}
      {error && <p className="error" role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
