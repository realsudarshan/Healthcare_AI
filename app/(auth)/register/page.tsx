"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { AuthForm } from "@/components/chat/auth-form";
import { SubmitButton } from "@/components/chat/submit-button";
import { type RegisterActionState, register } from "../actions";

export default function Page() {
  const router = useRouter();
  const [email, setEmail] = useState("");

  const [state, formAction] = useActionState<RegisterActionState, FormData>(
    register,
    { status: "idle" }
  );
  const isSuccessful =
    state.status === "success" || state.status === "requires_verification";

  useEffect(() => {
    if (state.status === "success") {
      router.replace("/login?registered=1");
    } else if (state.status === "requires_verification") {
      router.replace("/login?registered=verify");
    }
  }, [state.status, router]);

  const handleSubmit = (formData: FormData) => {
    setEmail(formData.get("email") as string);
    formAction(formData);
  };

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Create account</h1>
      <p className="text-sm text-muted-foreground">
        Get started with Healthcare Support
      </p>
      <div className="mt-4">
        <AuthForm
          action={handleSubmit}
          defaultEmail={email}
          error={state.message}
          passwordAutoComplete="new-password"
          passwordHint="At least 8 characters, with an uppercase letter, a lowercase letter, a number and a special character."
        >
          <SubmitButton isSuccessful={isSuccessful}>Sign up</SubmitButton>
          <p className="text-center text-[13px] text-muted-foreground">
            {"Have an account? "}
            <Link
              className="text-foreground underline-offset-4 hover:underline"
              href="/login"
            >
              Sign in
            </Link>
          </p>
        </AuthForm>
      </div>
    </>
  );
}
