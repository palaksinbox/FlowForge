// `npm run test:integration` must never "pass" by skipping: integration tests skip themselves without a database.
if (!process.env.MONGO_URL_TEST) {
  console.error('MONGO_URL_TEST is not set. Start MongoDB (docker compose up -d mongo) and run:');
  console.error('  MONGO_URL_TEST=mongodb://localhost:27017 npm run test:integration');
  process.exit(1);
}
