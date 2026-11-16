import assert from 'node:assert/strict';
import test from 'node:test';
import { clickableCommands } from '../bench/flow-commands.mjs';

test('lifecycle flow chooses only visible enabled commands', () => {
  const commands = [
    { id: 'transition', to: '拍摄中', visible: true, disabled: true, ariaDisabled: null },
    { id: 'transition', to: '剪辑中', visible: true, disabled: false, ariaDisabled: 'true' },
    { id: 'archive', to: null, visible: false, disabled: false, ariaDisabled: null },
    { id: 'transition', to: '待审', visible: true, disabled: false, ariaDisabled: null },
  ];
  assert.deepEqual(clickableCommands(commands), [commands[3]]);
});
