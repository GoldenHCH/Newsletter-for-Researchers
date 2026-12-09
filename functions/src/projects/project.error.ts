import { ProjectFailure } from './projects.types';

export class ProjectError extends Error {
  public constructor(
    public readonly failure: ProjectFailure,
    message: string,
  ) {
    super(message);
    this.name = 'ProjectError';
  }
}
