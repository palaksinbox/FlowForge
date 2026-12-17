import { useState, type FormEvent } from 'react';
import { CheckCircle2, Workflow } from 'lucide-react';
import { Banner, Button, TextField } from '@flowforge/ui';
import { CredentialsSchema } from '../contract';
import { useSignIn } from './auth.queries';
import styles from './SignInScreen.module.css';

type Mode = 'signIn' | 'register';
type FieldErrors = Partial<Record<'email' | 'password', string>>;

const POINTS = ['Draw workflows from triggers, HTTP calls, LLM steps and conditions', 'Pause for human approval, resume days later', 'Watch every run live, node by node'];

/** Sign in or create an account. Validates with the same schema the server uses. */
export function SignInScreen() {
  const [mode, setMode] = useState<Mode>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const submit = useSignIn(mode);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = CredentialsSchema.safeParse({ email, password });
    if (!parsed.success) {
      const errors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof FieldErrors;
        errors[key] ??= issue.message[0].toUpperCase() + issue.message.slice(1) + '.';
      }
      return setFieldErrors(errors);
    }
    setFieldErrors({});
    submit.mutate(parsed.data);
  }

  const switchMode = () => {
    setMode(mode === 'signIn' ? 'register' : 'signIn');
    setFieldErrors({});
    submit.reset();
  };

  return (
    <div className={styles.page}>
      <aside className={styles.brandPanel}>
        <div className={styles.brand}>
          <span className={styles.mark}>
            <Workflow size={18} strokeWidth={2.25} />
          </span>
          FlowForge
        </div>
        <div>
          <h1 className={styles.tagline}>Automations you can see.</h1>
          <ul className={styles.points}>
            {POINTS.map((p) => (
              <li key={p}>
                <CheckCircle2 size={16} />
                {p}
              </li>
            ))}
          </ul>
        </div>
        <p className={styles.footnote}>Self-hosted workflow automation</p>
      </aside>

      <main className={styles.formSide}>
        <form className={styles.card} onSubmit={onSubmit} noValidate>
          <h2 className={styles.title}>{mode === 'signIn' ? 'Sign in' : 'Create your account'}</h2>
          <p className={styles.subtitle}>{mode === 'signIn' ? 'Welcome back.' : 'It takes ten seconds.'}</p>

          {submit.error && <Banner>{submit.error.message}</Banner>}

          <TextField
            label="Email"
            type="email"
            autoComplete="email"
            placeholder="ada@company.com"
            value={email}
            error={fieldErrors.email}
            onChange={(e) => setEmail(e.target.value)}
            autoFocus
          />
          <TextField
            label="Password"
            type="password"
            autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
            hint={mode === 'register' ? 'At least 8 characters.' : undefined}
            value={password}
            error={fieldErrors.password}
            onChange={(e) => setPassword(e.target.value)}
          />

          <Button type="submit" variant="primary" loading={submit.isPending} className={styles.submit}>
            {mode === 'signIn' ? 'Sign in' : 'Create account'}
          </Button>

          <p className={styles.switch}>
            {mode === 'signIn' ? 'New here?' : 'Already have an account?'}{' '}
            <button type="button" className={styles.link} onClick={switchMode}>
              {mode === 'signIn' ? 'Create an account' : 'Sign in'}
            </button>
          </p>
        </form>
      </main>
    </div>
  );
}
