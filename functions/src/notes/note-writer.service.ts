import { getFirestore, Timestamp } from 'firebase-admin/firestore';

import { collections } from '../constants';
import { buildAppNote } from './describe-work.helper';

export class NoteWriterService {
  private readonly _firestore = getFirestore();

  public async createAppNote(userId: string, draft: Afterword.Types.IDescribeWorkResponse['note']): Promise<string> {
    const reference = await this._firestore.collection(collections.NOTES).add(buildAppNote(userId, draft, Timestamp.now()));

    return reference.id;
  }
}
