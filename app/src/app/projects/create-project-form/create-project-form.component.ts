import { Component, EventEmitter, Output, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { AlertBannerComponent } from '../../shared/components/alert-banner/alert-banner.component';
import { createProjectCopy, projectInputLimits } from '../projects.constants';
import { projectErrorMessage, trimmedRequired } from '../projects.helper';
import { ProjectsService } from '../services/projects.service';

@Component({
  selector: 'aw-create-project-form',
  standalone: true,
  imports: [
    AlertBannerComponent,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    ReactiveFormsModule,
  ],
  templateUrl: './create-project-form.component.html',
  styleUrl: './create-project-form.component.scss',
})
export class CreateProjectFormComponent {
  private readonly _projectsService = inject(ProjectsService);

  @Output() public readonly created = new EventEmitter<string>();
  @Output() public readonly cancelled = new EventEmitter<void>();
  @Output() public readonly submittingChange = new EventEmitter<boolean>();

  public readonly copy = createProjectCopy;
  public isSubmitting = false;
  public saveError = '';

  public readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', [trimmedRequired, Validators.maxLength(projectInputLimits.NAME_MAX)]],
  });

  public async onSubmit(): Promise<void> {
    if (this.form.invalid || this.isSubmitting) {
      return;
    }

    this.saveError = '';
    this._setSubmitting(true);

    try {
      const projectId = await this._projectsService.create(this.form.controls.name.value.trim());
      this.form.reset();
      this.created.emit(projectId);
    } catch (error) {
      console.error('Failed to create project', error);
      this.saveError = projectErrorMessage(error, createProjectCopy.CREATE_ERROR);
    } finally {
      this._setSubmitting(false);
    }
  }

  public onCancel(): void {
    if (this.isSubmitting) {
      return;
    }

    this.saveError = '';
    this.form.reset();
    this.cancelled.emit();
  }

  private _setSubmitting(isSubmitting: boolean): void {
    this.isSubmitting = isSubmitting;
    this.submittingChange.emit(isSubmitting);
  }
}
