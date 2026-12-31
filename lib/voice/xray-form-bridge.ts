/**
 * Lets the voice agent read and type into the X-ray form on screen. It offers
 * no way to submit: saving always takes a click from the clinician.
 */
export type XrayFormStatus = {
  confidence?: number;
  labClassification?: string;
  patientId: string;
  patientName: string;
  prediction?: string;
  step: string;
};

export type XrayFormFields = Record<string, unknown>;

export type XrayFormController = {
  fill: (form: "lab" | "clinical", fields: XrayFormFields) => unknown;
  getStatus: () => XrayFormStatus;
  /** Only before the X-ray is analyzed; afterwards the record is saved. */
  setPatient: (patient: {
    patientId?: string;
    patientName?: string;
  }) => unknown;
};

const controllers = new Map<string, XrayFormController>();

export function registerXrayForm(id: string, controller: XrayFormController) {
  controllers.set(id, controller);
  return () => {
    controllers.delete(id);
  };
}

/** The most recently opened form. */
export function getActiveXrayForm() {
  return [...controllers.values()].at(-1);
}

type FormControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function isFormControl(element: unknown): element is FormControl {
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLSelectElement ||
    element instanceof HTMLTextAreaElement
  );
}

function isCheckbox(control: FormControl): control is HTMLInputElement {
  return control instanceof HTMLInputElement && control.type === "checkbox";
}

/** Sets fields by name, rejecting any value the form itself would not accept. */
export function fillFormFields(form: HTMLFormElement, fields: XrayFormFields) {
  const rejected: string[] = [];

  for (const [name, value] of Object.entries(fields)) {
    const control = form.elements.namedItem(name);

    if (!isFormControl(control)) {
      rejected.push(name);
      continue;
    }
    if (isCheckbox(control)) {
      if (typeof value === "boolean") {
        control.checked = value;
      } else {
        rejected.push(name);
      }
      continue;
    }

    const previous = control.value;
    control.value = String(value);
    if (control.value !== String(value) || !control.checkValidity()) {
      control.value = previous;
      rejected.push(name);
    }
  }

  const controls = [...form.elements].filter(
    (element): element is FormControl =>
      isFormControl(element) && element.name !== ""
  );

  return {
    missingRequired: controls
      .filter((control) => control.required && !control.value)
      .map((control) => control.name),
    rejected,
    valuesOnScreen: Object.fromEntries(
      controls.map((control) => [
        control.name,
        isCheckbox(control) ? control.checked : control.value,
      ])
    ),
  };
}
