import test from 'node:test';
import assert from 'node:assert/strict';
import { sharedFile } from './paths.mjs';
const module = await import(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/arabic-name.ts'));
test('Arabic personal names get an editable English spelling without an external service',()=>{
 assert.equal(typeof module.arabicNameSuggestion,'function');
 assert.equal(module.arabicNameSuggestion('أحمد علي'),'Ahmad Ali');
 assert.equal(module.arabicNameSuggestion('مُحَمَّد  عَبْد الله'),'Muhammad Abd Allah');
 assert.equal(module.arabicNameSuggestion('نُور حسين'),'Nur Husayn');
 assert.equal(module.arabicNameSuggestion('علي-حسن'),'Ali-Hasan');
 assert.equal(module.arabicNameSuggestion('John Smith'),null);
 assert.equal(module.arabicNameSuggestion('<script>أحمد</script>'),null);
});
