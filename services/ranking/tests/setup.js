process.env.NODE_ENV = 'test';
// Lo sustituyen los tests que usan Mongo (MongoMemoryReplSet) antes de cargar la conexión.
process.env.MONGO_URL = 'mongodb://127.0.0.1:27017/ranking-test';
process.env.RANKING_API_KEY = 'test-ranking-key';
process.env.SPACE_URL = 'http://space.test/';
process.env.SPACE_API_KEY = 'test-space-key';
