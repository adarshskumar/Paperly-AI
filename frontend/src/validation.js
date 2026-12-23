import Ajv from 'ajv';
import schema from '../../backend/src/schemas/assessment.schema.json';

const ajv = new Ajv({ allErrors: true });
const validate = ajv.compile(schema);

// Check assessment inputs against the shared JSON schema and return validation errors.
export function validateAssessment(assessment) {
  if (validate(assessment)) return {};
  const errors = {};
  for (const error of validate.errors ?? []) {
    const field = error.instancePath.slice(1) || error.params.missingProperty;
    if (field && !errors[field]) {
      errors[field] = field === 'marks'
        ? 'Enter a whole number from 1 to 1000.'
        : error.keyword === 'maxLength'
          ? 'This value is too long.'
          : 'Enter a non-empty value.';
    }
  }
  return errors;
}
