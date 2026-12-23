import React, { useState } from 'react';

export default function QuestionPaper({ paper, draft }) {
  const [showAnswers, setShowAnswers] = useState(false);
  const stale = ['subject', 'grade', 'topic', 'marks'].some(
    field => String(paper.source[field]) !== String(draft[field]).trim()
  );
	// Displays the paper
  return (
    <section className="preview">
      <h2>Question paper</h2>
      <p>{paper.source.subject} · {paper.source.grade} · {paper.source.topic}</p>
      <p>Total marks {paper.source.marks}</p>
      {stale && <p className="error">This paper uses earlier assessment details. Generate a new paper to update it.</p>}
      <label className="answer-toggle">
        <input type="checkbox" checked={showAnswers} onChange={event => setShowAnswers(event.target.checked)} />
        Show answers
      </label>
      <ol className="questions">
        {paper.questions.map(item => (
          <li key={item.id}>
            <p>{item.question} <strong>({item.marks} marks)</strong></p>
            <small>{item.type.replaceAll('_', ' ')} · {item.difficulty}</small>
            {item.options.length > 0 && <ol type="A">{item.options.map(option => <li key={option}>{option}</li>)}</ol>}
            {showAnswers && <p><strong>Answer</strong> {item.answer}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}
