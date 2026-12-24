import { MongoClient } from "mongodb";

const uri = process.env.MONGODB_URI;

if (!uri) {
  throw new Error("Please add MONGODB_URI to .env.local");
}

const RETRY_AFTER_MS = 300;

// Kept on `global` so hot reloads in development share one connection.
const store = global as typeof globalThis & {
  _mongoClientPromise?: Promise<MongoClient>;
};

async function open(): Promise<MongoClient> {
  const connect = () =>
    new MongoClient(uri!, {
      // Give up on an unreachable database after 8 seconds, not 30.
      serverSelectionTimeoutMS: 8000,
      // Many small servers share the database's connection limit.
      maxPoolSize: 10,
      maxIdleTimeMS: 60_000,
    }).connect();

  try {
    return await connect();
  } catch (error) {
    // Usually a brief network hiccup while a new server starts.
    console.warn("[mongodb] Could not connect, trying once more.", error);
    await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
    return connect();
  }
}

function getClient(): Promise<MongoClient> {
  if (!store._mongoClientPromise) {
    const attempt = open();
    store._mongoClientPromise = attempt;
    // Never keep a failed connection: the next request must be able to try
    // again, otherwise this server would show errors until it is replaced.
    attempt.catch((error) => {
      console.error("[mongodb] Could not connect to the database.", error);
      if (store._mongoClientPromise === attempt) store._mongoClientPromise = undefined;
    });
  }
  return store._mongoClientPromise;
}

/** `await clientPromise` gives the shared client, connecting if needed. */
const clientPromise: PromiseLike<MongoClient> = {
  then: (onFulfilled, onRejected) => getClient().then(onFulfilled, onRejected),
};

export default clientPromise;
