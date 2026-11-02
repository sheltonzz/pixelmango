const { randomUUID } = require('crypto');

function createStore(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS agent_tasks (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, updated_at TEXT NOT NULL, payload TEXT NOT NULL
  ); CREATE INDEX IF NOT EXISTS agent_tasks_owner ON agent_tasks(user_id, updated_at);`);
  const operations = require('../admin-operations');
  operations.backfill(db, 'agent_tasks', 'wechat');
  const save = task => {
    task.updatedAt = new Date().toISOString();
    db.prepare('INSERT INTO agent_tasks VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at,payload=excluded.payload')
      .run(task.id, task.userId, task.updatedAt, JSON.stringify(task));
    operations.observe(db, task, 'wechat');
    return task;
  };
  return {
    save,
    get(id, userId) {
      const row = db.prepare('SELECT payload FROM agent_tasks WHERE id=? AND user_id=?').get(id, userId);
      return row ? JSON.parse(row.payload) : null;
    },
    all() { return db.prepare('SELECT payload FROM agent_tasks').all().map(row => JSON.parse(row.payload)); },
    list(userId, trashed = false) { return db.prepare('SELECT payload FROM agent_tasks WHERE user_id=? ORDER BY updated_at DESC').all(userId).map(row => JSON.parse(row.payload)).filter(task => Boolean(task.deletedAt) === trashed).slice(0, trashed ? 1000 : 100); },
    trash(id, userId) {
      const task=this.get(id,userId);if(!task)return null;
      task.deletedAt=new Date().toISOString();return save(task);
    },
    restore(id, userId) {
      const task=this.get(id,userId);if(!task)return null;
      delete task.deletedAt;return save(task);
    },
    remove(id, userId) { return db.prepare('DELETE FROM agent_tasks WHERE id=? AND user_id=?').run(id,userId).changes > 0; },
    create(userId, input) {
      return save({ id: randomUUID(), userId, ...input, status: 'ready', phase: 'research', revision: 0,
        spent: 0, steps: {}, events: [], artifacts: {}, createdAt: new Date().toISOString() });
    }
  };
}
module.exports = { createStore };
