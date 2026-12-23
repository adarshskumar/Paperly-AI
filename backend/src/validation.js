import Ajv from 'ajv';
import { readFileSync } from 'node:fs';

const schema = JSON.parse(readFileSync(new URL('./schemas/assessment.schema.json', import.meta.url), 'utf8'));
const ajv = new Ajv({ allErrors: true });
const validate = ajv.compile(schema);

// Check assessment inputs against the shared JSON schema and return validation errors.
export function validateAssessment(assessment) {
  if (validate(assessment)) return [];
  return (validate.errors ?? []).map(error => ({
    field: error.instancePath.slice(1) || error.params.missingProperty || error.params.additionalProperty || '',
    message: error.message
  }));
}
