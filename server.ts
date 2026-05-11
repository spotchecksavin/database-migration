import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { createServer } from 'http';
import crypto from 'crypto-js';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
app.use(cors());
app.use(helmet({
  contentSecurityPolicy: false
}));
app.use(express.json());

const PORT = 3000;

import { db } from './db/firebase';
import { 
  collection, 
  getDocs, 
  addDoc, 
  deleteDoc, 
  doc, 
  getDoc,
  updateDoc,
  setDoc,
  serverTimestamp,
  query,
  where
} from 'firebase/firestore';

// Helper for Firestore errors as per security guidelines
const handleFirestoreError = (error: unknown, operationType: string, path: string | null) => {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
};

async function setupServer() {
  if (process.env.NODE_ENV === 'production') {
    const path = await import('path');
    const { fileURLToPath } = await import('url');
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api')) return;
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

setupServer();

// Connections endpoints using Firestore
app.get('/api/connections', async (req, res) => {
  const path = 'connections';
  try {
    const snapshot = await getDocs(collection(db, path));
    const connections = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    res.json(connections);
  } catch (error) {
    handleFirestoreError(error, 'get', path);
  }
});

app.post('/api/connections', async (req, res) => {
  const path = 'connections';
  try {
    const connection = { 
      ...req.body, 
      createdAt: serverTimestamp() 
    };
    const docRef = await addDoc(collection(db, path), connection);
    res.json({ id: docRef.id, ...connection });
  } catch (error) {
    handleFirestoreError(error, 'create', path);
  }
});

app.delete('/api/connections/:id', async (req, res) => {
  const path = `connections/${req.params.id}`;
  try {
    await deleteDoc(doc(db, 'connections', req.params.id));
    res.sendStatus(204);
  } catch (error) {
    handleFirestoreError(error, 'delete', path);
  }
});

// Encryption secret - in production this would be a secure environment variable
const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'default-secret-key-12345';

const decrypt = (text: string) => {
  const bytes = crypto.AES.decrypt(text, ENCRYPTION_KEY);
  return bytes.toString(crypto.enc.Utf8);
};

app.post('/api/test-connection', async (req, res) => {
  const { type, connectionString } = req.body;
  try {
    if (type === 'postgres') {
      const { Pool } = await import('pg');
      // Added connection timeout for cloud environment safety
      const pool = new Pool({ 
        connectionString,
        connectionTimeoutMillis: 5000 
      });
      await pool.query('SELECT 1');
      await pool.end();
    } else if (type === 'mysql') {
      const mysql = await import('mysql2/promise');
      // Added connection timeout for cloud environment safety
      const connection = await mysql.createConnection({
        uri: connectionString,
        connectTimeout: 5000
      });
      await connection.query('SELECT 1');
      await connection.end();
    }
    res.json({ success: true, message: 'Connection successful' });
  } catch (error: any) {
    let message = error.message;
    if (message.includes('ETIMEDOUT')) {
      message = "Connection Timed Out. Private IPs (192.168.x.x) are not accessible from the cloud. Use ngrok or a public IP. Details: " + message;
    }
    res.status(400).json({ success: false, message });
  }
});

app.post('/api/migrate', async (req, res) => {
  const { source, target, tableMap } = req.body;
  const path = 'jobs';
  
  try {
    const jobData: any = {
      status: 'pending',
      progress: 0,
      total: 0,
      current: 0,
      table: tableMap.source,
      startTime: Date.now()
    };
    
    const docRef = await addDoc(collection(db, path), jobData);
    const jobId = docRef.id;

    res.json({ jobId });

    // Start migration in background
    startMigration(jobId, source, target, tableMap).catch(err => {
      console.error('Migration failed:', err);
      updateDoc(doc(db, 'jobs', jobId), {
        status: 'failed',
        error: err.message
      });
    });
  } catch (error) {
    handleFirestoreError(error, 'create', path);
  }
});

app.get('/api/status/:jobId', async (req, res) => {
  const jobId = req.params.jobId;
  const path = `jobs/${jobId}`;
  try {
    const docSnap = await getDoc(doc(db, 'jobs', jobId));
    if (!docSnap.exists()) {
       res.status(404).json({ error: 'Job not found' });
       return;
    }
    res.json({ id: docSnap.id, ...docSnap.data() });
  } catch (error) {
    handleFirestoreError(error, 'get', path);
  }
});

async function startMigration(jobId: string, source: any, target: any, tableMap: any) {
  const jobRef = doc(db, 'jobs', jobId);
  await updateDoc(jobRef, { status: 'processing' });

  try {
    // 1. Connect to both
    const { Pool } = await import('pg');
    const mysql = await import('mysql2/promise');

    let sourceClient: any;
    let targetClient: any;

    if (source.type === 'postgres') {
       sourceClient = new Pool({ 
         connectionString: source.connectionString,
         connectionTimeoutMillis: 5000
       });
    } else {
       sourceClient = await mysql.createConnection({
         uri: source.connectionString,
         connectTimeout: 5000
       });
    }

    if (target.type === 'postgres') {
       targetClient = new Pool({ 
         connectionString: target.connectionString,
         connectionTimeoutMillis: 5000
       });
    } else {
       targetClient = await mysql.createConnection({
         uri: target.connectionString,
         connectTimeout: 5000
       });
    }

    // 2. Get total count
    let totalCount = 0;
    if (source.type === 'postgres') {
       const res = await sourceClient.query(`SELECT COUNT(*) FROM ${tableMap.source}`);
       totalCount = parseInt(res.rows[0].count);
    } else {
       const [rows]: any = await sourceClient.execute(`SELECT COUNT(*) as count FROM ${tableMap.source}`);
       totalCount = rows[0].count;
    }

    await updateDoc(jobRef, { total: totalCount });

    // 3. Batch processing
    const BATCH_SIZE = 1000;
    let offset = 0;

    while (offset < totalCount) {
       let rows: any[] = [];
       if (source.type === 'postgres') {
          const res = await sourceClient.query(`SELECT * FROM ${tableMap.source} LIMIT ${BATCH_SIZE} OFFSET ${offset}`);
          rows = res.rows;
       } else {
          const [res]: any = await sourceClient.execute(`SELECT * FROM ${tableMap.source} LIMIT ${BATCH_SIZE} OFFSET ${offset}`);
          rows = res;
       }

       if (rows.length === 0) break;

       // Insert into target
       if (target.type === 'postgres') {
          for (const row of rows) {
             const keys = Object.keys(row);
             const values = Object.values(row);
             const placeholders = keys.map((_, i) => `$${i + 1}`).join(', ');
             const query = `INSERT INTO ${tableMap.target} (${keys.join(', ')}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`;
             await targetClient.query(query, values);
          }
       } else {
          for (const row of rows) {
             const keys = Object.keys(row);
             const values = Object.values(row);
             const placeholders = keys.map(() => '?').join(', ');
             const query = `INSERT IGNORE INTO ${tableMap.target} (${keys.join(', ')}) VALUES (${placeholders})`;
             await targetClient.execute(query, values);
          }
       }

       offset += rows.length;
       await updateDoc(jobRef, {
         current: offset,
         progress: Math.round((offset / totalCount) * 100)
       });
    }

    await updateDoc(jobRef, {
      status: 'completed',
      progress: 100
    });
    
    // Clean up
    if (source.type === 'postgres') await sourceClient.end();
    else await sourceClient.end();
    if (target.type === 'postgres') await targetClient.end();
    else await targetClient.end();

  } catch (err: any) {
    await updateDoc(jobRef, {
      status: 'failed',
      error: err.message
    });
    throw err;
  }
}

