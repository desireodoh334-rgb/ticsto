// State of the show/hide password button. The input keeps the same name and
// autocomplete either way; only its type changes, so password managers still
// recognise it.
export function passwordToggle(visible) {
  return {
    inputType: visible ? 'text' : 'password',
    label: visible ? 'Hide password' : 'Show password',
    pressed: visible,
  };
}
