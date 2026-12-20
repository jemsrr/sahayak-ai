// Creates the MongoDB Atlas Vector Search index used when VECTOR_SEARCH=atlas.
// Usage: npm run atlas:index   (requires an Atlas cluster in MONGODB_URI)
//
// Note: Atlas indexes have a fixed dimension (ATLAS_VECTOR_DIMENSIONS). Keep the
// embedding "dimensions" setting in the dashboard equal to it (768 by default).
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';

await mongoose.connect(env.mongoUri);
const collection = mongoose.connection.db.collection('chunks');

const definition = {
  fields: [
    { type: 'vector', path: 'embedding', numDimensions: env.atlasVectorDimensions, similarity: 'cosine' },
    { type: 'filter', path: 'bot' },
    { type: 'filter', path: 'embeddingSignature' },
  ],
};

try {
  const existing = await collection.listSearchIndexes(env.atlasVectorIndex).toArray();
  if (existing.length) {
    await collection.updateSearchIndex(env.atlasVectorIndex, definition);
    console.log(`Updated vector index "${env.atlasVectorIndex}".`);
  } else {
    await collection.createSearchIndex({ name: env.atlasVectorIndex, type: 'vectorSearch', definition });
    console.log(`Created vector index "${env.atlasVectorIndex}" (${env.atlasVectorDimensions} dims). It may take a minute to become queryable.`);
  }
} catch (err) {
  console.error('Failed to create the index. Atlas Vector Search requires a MongoDB Atlas cluster.\n', err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
