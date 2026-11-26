const test = require('node:test');
const assert = require('node:assert/strict');
const aiService = require('../src/services/ai.service');

test('builds journal-specific chat guidance and does not execute actions', async () => {
  const prompt = await aiService._buildSystemPrompt('journal');
  assert.match(prompt, /nhật ký cá nhân, bữa ăn và dinh dưỡng cơ bản/);
  assert.match(prompt, /thay thế tư vấn của chuyên gia y tế/);

  const actions = await aiService._executeActions([
    { type: 'create_todo', title: 'Không tạo task từ chat nhật ký' }
  ], 'journal');
  assert.equal(actions, null);
});
