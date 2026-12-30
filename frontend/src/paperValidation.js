// Convert editor values into trimmed, numeric question data for the API.
export function questionPayload(items) {
  return items.map(({ id, question, type, difficulty, marks, answer, options }) => ({
    ...(id ? { id } : {}),
    question: question.trim(), type, difficulty, marks: Number(marks),
    answer: answer.trim(), options: options.map(option => option.trim())
  }));
}

// Check edited questions and report any issues before saving.
export function paperErrors(questions, total) {
  const errors = [];
  if (questions.length < 1 || questions.length > 30) errors.push('Use between 1 and 30 questions.');
  const seen = new Set();
  for (const [index, item] of questions.entries()) {
    const prefix = 'Question ' + (index + 1) + ' needs ';
    if (!item.question) errors.push(prefix + 'question text.');
    const normalized = item.question.toLowerCase();
    if (normalized && seen.has(normalized)) errors.push('Question ' + (index + 1) + ' is a duplicate.');
    seen.add(normalized);
    if (!item.answer) errors.push(prefix + 'an answer.');
    if (!Number.isSafeInteger(item.marks) || item.marks < 1) errors.push(prefix + 'positive whole marks.');
    if (item.type === 'MCQ') {
      if (item.options.length !== 4 || item.options.some(option => !option) ||
          new Set(item.options.map(option => option.toLowerCase())).size !== 4 ||
          !item.options.includes(item.answer)) {
        errors.push(prefix + 'four distinct options and a matching answer.');
      }
    } else if (item.options.length) {
      errors.push(prefix + 'no options for this question type.');
    }
  }
  if (questions.reduce((sum, item) => sum + item.marks, 0) !== total) {
    errors.push('Question marks must add up to ' + total + '.');
  }
  return errors;
}
