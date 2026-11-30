import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from './auth.service';

@Component({
  selector: 'app-login-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './login-page.component.html',
  styleUrls: []
})
export class LoginPageComponent {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  loginMethod: 'username' | 'user_id' = 'user_id';
  identifier = '';
  password = '';
  showPassword = false;
  submitting = false;
  loginError = '';

  onSubmit(): void {
    const identifier = this.identifier.trim();
    if (!identifier || !this.password) {
      return;
    }

    this.submitting = true;
    this.loginError = '';
    this.authService.login(this.loginMethod, identifier, this.password).subscribe({
      next: () => {
        this.submitting = false;
        void this.router.navigateByUrl('/store');
      },
      error: error => {
        this.submitting = false;
        this.loginError = error instanceof HttpErrorResponse
          ? error.error?.detail ?? 'Could not log in. Check your login details.'
          : 'Could not log in. Check your connection and try again.';
      }
    });
  }
}