const mongoose = require('mongoose');
const { ownershipPlugin } = require('../middleware/ownership');

// ==================== MONGODB CONFIG ====================
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/TaskFlowDB';

const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  passwordSalt: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

function getSafeMongoTarget(uri) {
  try {
    const parsed = new URL(uri);
    return `${parsed.protocol}//${parsed.hostname}${parsed.pathname}`;
  } catch {
    return 'configured MongoDB URI';
  }
}

/**
 * Connect to MongoDB
 */
async function connectDB() {
  try {
    await mongoose.connect(MONGO_URI);
    await Schedule.syncIndexes();
    console.log(`✅ Đã kết nối MongoDB: ${getSafeMongoTarget(MONGO_URI)}`);
  } catch (err) {
    console.error('❌ Lỗi kết nối MongoDB:', err.message);
    throw err;
  }
}

// ==================== SCHEMAS ====================

const todoSchema = new mongoose.Schema({
  title:       { type: String, required: true },
  description: { type: String, default: '' },
  completed:   { type: Boolean, default: false },
  priority:    { type: String, default: 'none', enum: ['none', 'low', 'medium', 'high'] },
  deadline:    { type: String, default: null },
  deadlineReminderSentAt: { type: Date, default: null },
  completedAt: { type: String, default: null },
  createdAt:   { type: String, required: true },
  order:       { type: Number, default: 0 },
  recurrence:  { type: String, default: 'none', enum: ['none', 'daily', 'weekly', 'monthly'] },
  project:     { type: String, default: '' },
  tags:        [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tag' }],
  subtasks:    [{ 
    title:     { type: String, required: true },
    completed: { type: Boolean, default: false }
  }]
});

const scheduleSchema = new mongoose.Schema({
  key: { type: String, required: true, default: 'main' },
  data: { type: mongoose.Schema.Types.Mixed, default: null },
  sentOccurrences: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  updatedAt: { type: Date, default: Date.now }
});

// Add database indexes for better query performance
todoSchema.index({ completed: 1, deadline: 1 });
todoSchema.index({ completed: 1, deadlineReminderSentAt: 1, deadline: 1 });
todoSchema.index({ order: 1, createdAt: -1 });
todoSchema.index({ createdAt: -1 });
todoSchema.index({ title: 'text', description: 'text' });
todoSchema.index({ project: 1 });

// Virtual "id" trả về _id dạng string
todoSchema.set('toJSON', {
  virtuals: true,
  transform: (doc, ret) => {
    ret.id = ret._id ? ret._id.toString() : undefined;
    if (ret.subtasks) {
      ret.subtasks = ret.subtasks.map(s => ({
        id: s._id.toString(),
        title: s.title,
        completed: s.completed
      }));
    }
    if (ret.order === undefined) ret.order = 0;
    if (ret.recurrence === undefined) ret.recurrence = 'none';
    delete ret._id;
    delete ret.__v;
    return ret;
  }
});

const tagSchema = new mongoose.Schema({
  name:  { type: String, required: true, unique: true },
  color: { type: String, default: '#78716c' }
});

tagSchema.set('toJSON', {
  virtuals: true,
  transform: (doc, ret) => {
    ret.id = ret._id ? ret._id.toString() : undefined;
    delete ret._id;
    delete ret.__v;
    return ret;
  }
});

// ==================== HABIT TRACKER SCHEMAS ====================

const habitSchema = new mongoose.Schema({
  name:      { type: String, required: true },
  icon:      { type: String, default: '✅' },
  color:     { type: String, default: '#7c7268' },
  order:     { type: Number, default: 0 },
  archived:  { type: Boolean, default: false },
  createdAt: { type: String, required: true }
});

// Add indexes for habit queries
habitSchema.index({ archived: 1 });
habitSchema.index({ createdAt: -1 });

habitSchema.set('toJSON', {
  virtuals: true,
  transform: (doc, ret) => {
    ret.id = ret._id ? ret._id.toString() : undefined;
    delete ret._id;
    delete ret.__v;
    return ret;
  }
});

const habitLogSchema = new mongoose.Schema({
  habitId: { type: mongoose.Schema.Types.ObjectId, ref: 'Habit', required: true },
  date:    { type: String, required: true }, // YYYY-MM-DD
  done:    { type: Boolean, default: true }
});

habitLogSchema.index({ habitId: 1, date: 1 }, { unique: true });
habitLogSchema.index({ date: 1, done: 1 });
habitLogSchema.index({ habitId: 1, done: 1, date: -1 });

habitLogSchema.set('toJSON', {
  virtuals: true,
  transform: (doc, ret) => {
    ret.id = ret._id.toString();
    ret.habitId = ret.habitId.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  }
});

// ==================== SECOND BRAIN SCHEMAS ====================

const noteSchema = new mongoose.Schema({
  title:       { type: String, required: true },
  content:     { type: String, default: '' },
  url:         { type: String, default: '' },
  type:        { type: String, default: 'note', enum: ['note', 'link', 'image'] },
  category:    { type: String, default: '' },
  tags:        [{ type: String }],
  pinned:      { type: Boolean, default: false },
  archived:    { type: Boolean, default: false },
  order:       { type: Number, default: 0 },
  color:       { type: String, default: '' },
  favicon:     { type: String, default: '' },
  createdAt:   { type: String, required: true },
  updatedAt:   { type: String, required: true }
});

noteSchema.index({ archived: 1, pinned: -1, order: 1, updatedAt: -1 });
noteSchema.index({ archived: 1, category: 1 });
noteSchema.index({ archived: 1, type: 1 });
noteSchema.index({ title: 'text', content: 'text', tags: 'text' });

noteSchema.set('toJSON', {
  virtuals: true,
  transform: (doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  }
});

// ==================== ENGLISH LEARNING SCHEMAS ====================

const englishProgressSchema = new mongoose.Schema({
  lessonId:    { type: String, required: true },
  score:       { type: Number, default: 0 },
  totalQ:      { type: Number, default: 0 },
  attempts:    { type: Number, default: 0 },
  bestScore:   { type: Number, default: 0 },
  lastPractice:{ type: String, default: '' },
  createdAt:   { type: String, required: true }
});

englishProgressSchema.index({ lessonId: 1 }, { unique: true });

englishProgressSchema.set('toJSON', {
  virtuals: true,
  transform: (doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  }
});

const vocabSchema = new mongoose.Schema({
  word:        { type: String, required: true },
  meaning:     { type: String, required: true },
  example:     { type: String, default: '' },
  phonetic:    { type: String, default: '' },
  category:    { type: String, default: 'general' },
  level:       { type: String, default: 'beginner', enum: ['beginner', 'intermediate', 'advanced'] },
  mastered:    { type: Boolean, default: false },
  reviewCount: { type: Number, default: 0 },
  nextReview:  { type: String, default: '' },
  // SM-2 Spaced Repetition fields
  easeFactor:  { type: Number, default: 2.5 },
  interval:    { type: Number, default: 0 },
  repetition:  { type: Number, default: 0 },
  createdAt:   { type: String, required: true }
});

// Add indexes for vocab queries
vocabSchema.index({ mastered: 1, nextReview: 1 });
vocabSchema.index({ mastered: 1, nextReview: 1, createdAt: -1 });
vocabSchema.index({ createdAt: -1 });
vocabSchema.index({ word: 1 });
vocabSchema.index({ category: 1 });
vocabSchema.index({ level: 1 });

vocabSchema.set('toJSON', {
  virtuals: true,
  transform: (doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  }
});

const englishMindmapSchema = new mongoose.Schema({
  title:     { type: String, default: 'English Mindmap' },
  tree:      { type: mongoose.Schema.Types.Mixed, default: {} },
  createdAt: { type: String, required: true },
  updatedAt: { type: String, required: true }
});

englishMindmapSchema.set('toJSON', {
  virtuals: true,
  transform: (doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  }
});

// ==================== TRADING SCHEMAS ====================

const tradeSchema = new mongoose.Schema({
  symbol:       { type: String, required: true },             // BTC/USDT, AAPL, EUR/USD
  type:         { type: String, required: true, enum: ['buy', 'sell', 'long', 'short'] },
  status:       { type: String, default: 'open', enum: ['open', 'closed', 'cancelled'] },
  entryPrice:   { type: Number, required: true },
  exitPrice:    { type: Number, default: null },
  currentPrice: { type: Number, default: null },
  quantity:     { type: Number, required: true },
  leverage:     { type: Number, default: 1 },
  stopLoss:     { type: Number, default: null },
  takeProfit:   { type: Number, default: null },
  fees:         { type: Number, default: 0 },
  pnl:          { type: Number, default: 0 },
  pnlPercent:   { type: Number, default: 0 },
  strategy:     { type: String, default: '' },
  exchange:     { type: String, default: '' },                // Binance, Bybit, MetaTrader
  market:       { type: String, default: 'crypto', enum: ['crypto', 'forex', 'stock', 'futures', 'options'] },
  timeframe:    { type: String, default: '' },                // 1m, 5m, 1h, 4h, 1d
  setup:        { type: String, default: '' },                // Trade setup description
  notes:        { type: String, default: '' },
  tags:         [{ type: String }],
  emotion:      { type: String, default: 'neutral', enum: ['confident', 'neutral', 'fearful', 'greedy', 'fomo', 'revenge'] },
  rating:       { type: Number, default: 0, min: 0, max: 5 },
  screenshot:   { type: String, default: '' },
  entryDate:    { type: String, required: true },
  exitDate:     { type: String, default: null },
  importKey:   { type: String, default: null, select: false },
  importSource: { type: String, default: null, enum: [null, 'mt5'] },
  createdAt:    { type: String, required: true },
  updatedAt:    { type: String, required: true }
});

tradeSchema.index({ symbol: 1, status: 1 });
tradeSchema.index({ status: 1, exitDate: -1 });
tradeSchema.index({ entryDate: -1, status: 1 });
tradeSchema.index({ market: 1 });
tradeSchema.index({ strategy: 1, status: 1 });
tradeSchema.index({ strategy: 'text', notes: 'text', symbol: 'text' });
tradeSchema.index(
  { ownerId: 1, exchange: 1, importKey: 1 },
  { unique: true, partialFilterExpression: { importKey: { $type: 'string' } } }
);

tradeSchema.set('toJSON', {
  virtuals: true,
  transform: (doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  }
});

const tradingAccountSchema = new mongoose.Schema({
  name:         { type: String, required: true },             // Account name
  exchange:     { type: String, default: '' },
  balance:      { type: Number, default: 0 },
  initialBalance: { type: Number, default: 0 },
  currency:     { type: String, default: 'USDT' },
  isDefault:    { type: Boolean, default: false },
  notes:        { type: String, default: '' },
  createdAt:    { type: String, required: true },
  updatedAt:    { type: String, required: true }
});

const mt5ConnectionSchema = new mongoose.Schema({
  tokenHash: { type: String, required: true, unique: true, select: false },
  active: { type: Boolean, default: true },
  accountLogin: { type: String, default: '' },
  accountServer: { type: String, default: '' },
  lastSyncAt: { type: Date, default: null },
  lastSyncCounts: { type: mongoose.Schema.Types.Mixed, default: null },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});
mt5ConnectionSchema.index(
  { ownerId: 1, active: 1 },
  { unique: true, partialFilterExpression: { active: true } }
);

const mt5CandleSchema = new mongoose.Schema({
  time: { type: Number, required: true },
  open: { type: Number, required: true },
  high: { type: Number, required: true },
  low: { type: Number, required: true },
  close: { type: Number, required: true },
  volume: { type: Number, default: 0 }
}, { _id: false });

const mt5MarketDataSchema = new mongoose.Schema({
  accountKey: { type: String, required: true },
  accountLogin: { type: String, required: true },
  accountServer: { type: String, required: true },
  symbol: { type: String, required: true },
  timeframe: { type: String, required: true },
  candles: { type: [mt5CandleSchema], default: [] },
  lastCandleAt: { type: Number, required: true },
  lastSyncAt: { type: Date, required: true },
  updatedAt: { type: Date, required: true }
});
mt5MarketDataSchema.index(
  { ownerId: 1, accountKey: 1, symbol: 1, timeframe: 1 },
  { unique: true }
);

tradingAccountSchema.set('toJSON', {
  virtuals: true,
  transform: (doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  }
});

// ==================== PERSONAL JOURNAL ====================
const journalEntrySchema = new mongoose.Schema({
  type: {
    type: String,
    required: true,
    enum: ['weight', 'memory', 'wishlist', 'meal']
  },
  date: {
    type: String,
    default: '',
    validate: {
      validator(value) {
        if (this.type === 'wishlist' && !value) return true;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
        const parsed = new Date(`${value}T00:00:00.000Z`);
        return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
      },
      message: 'Ngày ghi chép không hợp lệ'
    }
  },
  weight: {
    type: Number,
    min: 1,
    max: 500,
    required() { return this.type === 'weight'; }
  },
  title: {
    type: String,
    default: '',
    trim: true,
    maxlength: 160,
    required() {
      if (typeof this.getFilter === 'function' && typeof this.getUpdate === 'function') {
        const filter = this.getFilter();
        const update = this.getUpdate();
        const type = filter.type || update?.$set?.type || update?.$setOnInsert?.type;
        return type !== 'weight';
      }
      return this.type !== 'weight';
    }
  },
  content: { type: String, default: '', maxlength: 5000 },
  mealTime: {
    type: String,
    default: '',
    validate: {
      validator(value) {
        return this.type !== 'meal' || /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
      },
      message: 'Thời gian ăn không hợp lệ'
    }
  },
  calories: {
    type: Number,
    min: 0,
    max: 10000,
    required() { return this.type === 'meal'; }
  },
  calorieReason: { type: String, default: '', maxlength: 500 },
  status: {
    type: String,
    default: 'want',
    enum: ['want', 'in-progress', 'done']
  },
  category: { type: String, default: '', trim: true, maxlength: 60 },
  createdAt: { type: String, required: true },
  updatedAt: { type: String, required: true }
});

journalEntrySchema.index({ ownerId: 1, type: 1, date: -1 });
journalEntrySchema.index(
  { ownerId: 1, type: 1, date: 1 },
  { unique: true, partialFilterExpression: { type: 'weight' } }
);
journalEntrySchema.set('toJSON', {
  virtuals: true,
  transform: (doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    delete ret.ownerId;
    return ret;
  }
});

// ==================== NOTE VERSION ====================
const noteVersionSchema = new mongoose.Schema({
  noteId:    { type: mongoose.Schema.Types.ObjectId, ref: 'Note', required: true },
  title:     { type: String, required: true },
  content:   { type: String, default: '' },
  url:       { type: String, default: '' },
  category:  { type: String, default: '' },
  tags:      [{ type: String }],
  savedAt:   { type: String, required: true }
});
noteVersionSchema.index({ noteId: 1, savedAt: -1 });
noteVersionSchema.set('toJSON', {
  virtuals: true, transform: (_, ret) => { ret.id = ret._id.toString(); delete ret._id; delete ret.__v; return ret; }
});

for (const schema of [
  todoSchema, scheduleSchema, tagSchema, habitSchema, habitLogSchema, noteSchema,
  noteVersionSchema, englishProgressSchema, vocabSchema, englishMindmapSchema,
  tradeSchema, tradingAccountSchema, mt5ConnectionSchema, mt5MarketDataSchema, journalEntrySchema
]) {
  schema.plugin(ownershipPlugin);
}
scheduleSchema.index({ ownerId: 1, key: 1 }, { unique: true });

const Todo = mongoose.model('Todo', todoSchema);
const Schedule = mongoose.model('Schedule', scheduleSchema);
const Tag  = mongoose.model('Tag', tagSchema);
const Habit = mongoose.model('Habit', habitSchema);
const HabitLog = mongoose.model('HabitLog', habitLogSchema);
const Note = mongoose.model('Note', noteSchema);
const NoteVersion = mongoose.model('NoteVersion', noteVersionSchema);

const EnglishProgress = mongoose.model('EnglishProgress', englishProgressSchema);
const Vocab = mongoose.model('Vocab', vocabSchema);
const EnglishMindmap = mongoose.model('EnglishMindmap', englishMindmapSchema);
const Trade = mongoose.model('Trade', tradeSchema);
const TradingAccount = mongoose.model('TradingAccount', tradingAccountSchema);
const Mt5Connection = mongoose.model('Mt5Connection', mt5ConnectionSchema);
const Mt5MarketData = mongoose.model('Mt5MarketData', mt5MarketDataSchema);
const JournalEntry = mongoose.model('JournalEntry', journalEntrySchema);
const User = mongoose.model('User', userSchema);

module.exports = {
  connectDB, Todo, Schedule, Tag, Habit, HabitLog, Note, NoteVersion,
  EnglishProgress, Vocab, EnglishMindmap, Trade, TradingAccount, Mt5Connection, Mt5MarketData, JournalEntry,
  User, mongoose
};
