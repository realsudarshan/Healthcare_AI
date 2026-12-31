"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useActionState, useEffect, useState } from "react";

import { AuthForm } from "@/components/chat/auth-form";
import { SubmitButton } from "@/components/chat/submit-button";
import { type LoginActionState, login } from "../actions";

function RegisteredNotice() {
  const registered = useSearchParams().get("registered");

  if (!registered) {
    return null;
  }

  return (
    <output className="mt-2 block rounded-lg border border-green-600/30 bg-green-600/10 px-3 py-2 text-sm text-green-700 dark:text-green-400">
      {registered === "verify"
        ? "Account created. Check your email to verify your account, then sign in."
        : "Account created. Sign in to continue."}
    </output>
  );
}

export default function Page() {
  const [email, setEmail] = useState("");

  const [state, formAction] = useActionState<LoginActionState, FormData>(
    login,
    { status: "idle" }
  );
  const isSuccessful = state.status === "success";

  useEffect(() => {
    if (isSuccessful) {
      // Full page load, so no guest session or cached guest chats carry over.
      window.location.replace(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/`);
    }
  }, [isSuccessful]);

  const handleSubmit = (formData: FormData) => {
    setEmail(formData.get("email") as string);
    formAction(formData);
  };

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
      <p className="text-sm text-muted-foreground">
        Sign in to Healthcare Support to continue
      </p>
      <Suspense fallback={null}>
        <RegisteredNotice />
      </Suspense>
      <div className="mt-4">
        <AuthForm
          action={handleSubmit}
          defaultEmail={email}
          error={state.message}
          passwordAutoComplete="current-password"
        >
          <SubmitButton isSuccessful={isSuccessful}>Sign in</SubmitButton>
          <p className="text-center text-[13px] text-muted-foreground">
            {"No account? "}
            <Link
              className="text-foreground underline-offset-4 hover:underline"
              href="/register"
            >
              Sign up
            </Link>
          </p>
        </AuthForm>
      </div>
    </>
  );
}
