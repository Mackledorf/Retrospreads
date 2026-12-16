import type { InputHTMLAttributes } from 'react'

type FormInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> & {
  id: string
  label: string
}

function FormInput({ id, label, ...inputProps }: FormInputProps) {
  return (
    <div className="form-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} {...inputProps} />
    </div>
  )
}

export default FormInput
