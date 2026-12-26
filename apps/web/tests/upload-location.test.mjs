import assert from 'node:assert/strict';
import { it } from 'node:test';
import { uploadApi } from '../lib/upload-location.ts';

it('uses this server when it takes uploads itself, and otherwise the HTTPS upload server', () => {
  assert.equal(uploadApi({}), undefined);
  assert.equal(uploadApi({ PIPELINE_STORAGE: 'r2', REA_UPLOAD_ORIGIN: 'https://analysis.example.com' }), '');
  assert.equal(uploadApi({ PIPELINE_STORAGE: 'local' }), '');
  assert.equal(uploadApi({ REA_UPLOAD_ORIGIN: 'https://analysis.example.com' }), 'https://analysis.example.com');
});

it('never places URL credentials, query secrets, arbitrary schemes or paths in upload navigation', () => {
  for (const value of ['not a url', 'javascript:alert(1)', 'http://analysis.example.com', 'https://key@analysis.example.com', 'https://analysis.example.com/?key=secret', 'https://analysis.example.com/#secret', 'https://analysis.example.com/other']) {
    assert.equal(uploadApi({ REA_UPLOAD_ORIGIN: value }), undefined);
  }
});
