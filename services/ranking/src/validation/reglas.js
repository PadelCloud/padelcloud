const OBJECT_ID = /^[0-9a-f]{24}$/i;

const isObjectId = (value) => typeof value === 'string' && OBJECT_ID.test(value);
const isText = (value) => typeof value === 'string' && value.trim() !== '';

module.exports = { isObjectId, isText };
