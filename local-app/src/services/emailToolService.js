const { glodaSearch } = require('./glodaService');

async function searchEmail(filter) {
  return glodaSearch(filter, 'fullText');
}

module.exports = {
  searchEmail
};
