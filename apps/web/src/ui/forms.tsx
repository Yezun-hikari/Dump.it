import { useId, useState, type InputHTMLAttributes, type ReactNode, type Ref, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { t } from '../i18n/index.ts';
import { IconButton } from './Button.tsx';
import { Icon } from './Icon.tsx';

interface FieldProps { label: string; hideLabel?: boolean; hint?: ReactNode; error?: string | null }

/** Label, hint and error around a control. `children` receives the ids it has to carry. */
export function Field({ label, hideLabel, hint, error, children }: FieldProps & {
  children(props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true }): ReactNode;
}) {
  const id = useId();
  const described = [hint && `${id}h`, error && `${id}e`].filter(Boolean).join(' ') || undefined;
  return (
    <div className="field">
      <label htmlFor={id} className={hideLabel ? 'sr-only' : undefined}>{label}</label>
      {children({ id, 'aria-describedby': described, ...(error && { 'aria-invalid': true as const }) })}
      {hint && <p id={`${id}h`} className="hint">{hint}</p>}
      {error && <p id={`${id}e`} className="error" role="alert">{error}</p>}
    </div>
  );
}

export function Input({ label, hideLabel, hint, error, className = '', ...rest }: FieldProps & InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <Field {...{ label, hideLabel, hint, error }}>{(p) => <input className={`input ${className}`} {...p} {...rest} />}</Field>;
}

export function PasswordInput(props: Omit<Parameters<typeof Input>[0], 'type'>) {
  const { label, hideLabel, hint, error, ...rest } = props;
  const [visible, setVisible] = useState(false);
  return (
    <Field {...{ label, hideLabel, hint, error }}>{(p) => (
      <div className="input-group">
        <input className="input" {...p} {...rest} type={visible ? 'text' : 'password'} autoCapitalize="none" spellCheck={false} />
        <IconButton icon={visible ? 'eye_off' : 'eye'} label={t(visible ? 'auth.hide_password' : 'auth.show_password')} onClick={() => setVisible(!visible)} />
      </div>
    )}</Field>
  );
}

export function Textarea({ label, hideLabel, hint, error, ...rest }: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) {
  return <Field {...{ label, hideLabel, hint, error }}>{(p) => <textarea className="input" {...p} {...rest} />}</Field>;
}

export function Select<V extends string | number>({ label, hideLabel, hint, error, value, options, onChange, ...rest }:
  FieldProps & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value'> & { value: V; options: { value: V; label: string }[]; onChange(value: NoInfer<V>): void }) {
  return (
    <Field {...{ label, hideLabel, hint, error }}>{(p) => (
      <div className="select">
        <select className="input" {...p} {...rest} value={value} onChange={(e) => onChange(options[e.target.selectedIndex]!.value)}>
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <Icon name="chevron_down" size={16} />
      </div>
    )}</Field>
  );
}

interface ToggleProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'checked' | 'type' | 'role'> {
  label: ReactNode; hint?: ReactNode; checked: boolean; onChange(checked: boolean): void;
}
function Toggle({ label, hint, checked, onChange, role, ...rest }: ToggleProps & { role?: 'switch' }) {
  const id = useId();
  return (
    <label className={role ? 'toggle toggle-switch' : 'toggle'}>
      <input type="checkbox" role={role} checked={checked} onChange={(e) => onChange(e.target.checked)} aria-describedby={hint ? id : undefined} {...rest} />
      <span className="toggle-text">{label}{hint && <small id={id} className="hint">{hint}</small>}</span>
    </label>
  );
}
export const Checkbox = (props: ToggleProps) => <Toggle {...props} />;
/** For settings that take effect at once. */
export const Switch = (props: ToggleProps) => <Toggle {...props} role="switch" />;

export const FormError = ({ children }: { children?: ReactNode }) => (children ? <p className="form-error" role="alert"><Icon name="warning" size={18} />{children}</p> : null);
