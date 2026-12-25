import test from 'node:test';
import assert from 'node:assert/strict';
import { controlClass, controlClasses } from '../src/components/ui/controlStyles.js';
test('DEBT-10: shared presets preserve control styling for four existing pages',()=>{
  for(const name of ['testing','scenarios','mock','reports']){
    assert.match(controlClasses[name].button,/rounded-lg/);
    assert.match(controlClasses[name].input,/focus/);
  }
  assert.equal(controlClass('button','mock'),controlClasses.mock.button);
  assert.equal(controlClass('input','testing'),controlClasses.testing.input);
});
test('DEBT-10: invalid control variant/preset fails closed',()=>{
  assert.throws(()=>controlClass('delete','reports'));
  assert.throws(()=>controlClass('input','unknown'));
});
