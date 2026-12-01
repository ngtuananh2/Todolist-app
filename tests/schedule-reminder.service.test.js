const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SCHEDULE_TIMEZONE = 'Asia/Ho_Chi_Minh';
process.env.SMTP_HOST = 'smtp.example.test';
process.env.SMTP_USER = 'sender@example.test';
process.env.SMTP_PASS = 'test-password';

const nodemailer = require('nodemailer');
const originalCreateTransport = nodemailer.createTransport;
const sentMessages = [];
nodemailer.createTransport = () => ({
  sendMail: async message => {
    sentMessages.push(message);
    return { messageId: 'test-message' };
  }
});

const { Schedule } = require('../src/config/database');
const originalFindOne = Schedule.findOne;
const originalUpdateOne = Schedule.updateOne;
const { checkDueScheduleItems, getDueDeadline } = require('../src/services/scheduleReminder.service');

test('sends all due schedule activity types and catches up within the same day', async () => {
  const updates = [];
  sentMessages.length = 0;
  Schedule.findOne = () => ({
    lean: async () => ({
      data: {
        _mode: 'single',
        scheduleDate: '2026-12-01',
        schedule: [
          { _wid: 'meal', type: 'meal', title: 'Ăn sáng', time: '08:00' },
          { _wid: 'break', type: 'break', title: 'Nghỉ trưa', time: '12:00' },
          { _wid: 'exercise', type: 'exercise', title: 'Tập thể dục', time: '15:00' },
          { _wid: 'free', type: 'free', title: 'Thời gian rảnh', time: '17:30' },
          { _wid: 'task', type: 'task', title: 'Làm việc', time: '16:00' }
        ]
      },
      sentOccurrences: {}
    })
  });
  Schedule.updateOne = async (...args) => updates.push(args);

  try {
    await checkDueScheduleItems(new Date('2026-12-01T10:00:00.000Z'));

    assert.deepEqual(sentMessages.map(message => message.text.split('\n')[0]), [
      'Đã đến giờ: Ăn sáng',
      'Đã đến giờ: Nghỉ trưa',
      'Đã đến giờ: Tập thể dục',
      'Đã đến giờ: Làm việc'
    ]);
    assert.equal(updates.length, 4);
  } finally {
    Schedule.findOne = originalFindOne;
    Schedule.updateOne = originalUpdateOne;
  }
});

test('catches up todo deadlines only on their configured local date', () => {
  const now = new Date('2026-12-01T10:00:00.000Z');

  assert.ok(getDueDeadline('2026-12-01T08:00', now) > 15 * 60 * 1000);
  assert.ok(getDueDeadline('2026-12-01T08:00:00+07:00', now) > 15 * 60 * 1000);
  assert.equal(getDueDeadline('2026-11-30T23:59', now), null);
  assert.equal(getDueDeadline('2026-12-01T19:00', now), null);
});

test('does not send schedule reminders from a previous calendar day', async () => {
  sentMessages.length = 0;
  Schedule.findOne = () => ({
    lean: async () => ({
      data: {
        _mode: 'single',
        scheduleDate: '2026-11-30',
        schedule: [{ _wid: 'old', type: 'meal', title: 'Bữa ăn cũ', time: '23:00' }]
      },
      sentOccurrences: {}
    })
  });

  try {
    await checkDueScheduleItems(new Date('2026-12-01T10:00:00.000Z'));
    assert.equal(sentMessages.length, 0);
  } finally {
    Schedule.findOne = originalFindOne;
    Schedule.updateOne = originalUpdateOne;
    nodemailer.createTransport = originalCreateTransport;
  }
});
