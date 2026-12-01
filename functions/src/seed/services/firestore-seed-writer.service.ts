import { getFirestore, WriteBatch } from 'firebase-admin/firestore';

import { seedConfig } from '../seed.constants';
import { ISeedWriter } from './seed-writer.interfaces';

export class FirestoreSeedWriter implements ISeedWriter {
  private readonly _firestore = getFirestore();
  private _batch: WriteBatch = this._firestore.batch();
  private _pendingWrites = 0;

  public async set(collection: string, id: string, data: object): Promise<void> {
    this._batch.set(this._firestore.collection(collection).doc(id), data, { merge: true });
    await this._counted();
  }

  public async overwrite(collection: string, id: string, data: object): Promise<void> {
    this._batch.set(this._firestore.collection(collection).doc(id), data);
    await this._counted();
  }

  public async remove(collection: string, id: string): Promise<void> {
    this._batch.delete(this._firestore.collection(collection).doc(id));
    await this._counted();
  }

  public async idsWhere(collection: string, field: string, value: string): Promise<string[]> {
    const snapshot = await this._firestore.collection(collection).where(field, '==', value).select().get();

    return snapshot.docs.map((document) => document.id);
  }

  public async flush(): Promise<void> {
    if (this._pendingWrites === 0) {
      return;
    }

    await this._batch.commit();
    this._batch = this._firestore.batch();
    this._pendingWrites = 0;
  }

  private async _counted(): Promise<void> {
    this._pendingWrites += 1;

    if (this._pendingWrites >= seedConfig.MAX_BATCH_WRITES) {
      await this.flush();
    }
  }
}
