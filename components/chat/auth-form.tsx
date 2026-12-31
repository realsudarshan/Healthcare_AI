"use client";

import { EyeIcon, EyeOffIcon } from "lucide-react";
import Form from "next/form";
import { useCallback, useState } from "react";

import { Input } from "../ui/input";
import { Label } from "../ui/label";

const inputClassName =
  "h-10 rounded-lg border-border/50 bg-muted/50 text-sm transition-colors focus:border-foreground/20 focus:bg-muted";

export function AuthForm({
  action,
  children,
  defaultEmail = "",
  error,
  passwordAutoComplete,
  passwordHint,
}: {
  action: NonNullable<
    string | ((formData: FormData) => void | Promise<void>) | undefined
  >;
  children: React.ReactNode;
  defaultEmail?: string;
  error?: string;
  passwordAutoComplete: "current-password" | "new-password";
  passwordHint?: string;
}) {
  const [showPassword, setShowPassword] = useState(false);
  const togglePassword = useCallback(
    () => setShowPassword((shown) => !shown),
    []
  );

  return (
    <Form action={action} className="flex flex-col gap-4">
      {error ? (
        <p
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          data-testid="auth-error"
          role="alert"
        >
          {error}
        </p>
      ) : null}

      <div className="flex flex-col gap-2">
        <Label className="font-normal text-muted-foreground" htmlFor="email">
          Email
        </Label>
        <Input
          autoComplete="email"
          autoFocus
          className={inputClassName}
          defaultValue={defaultEmail}
          id="email"
          name="email"
          placeholder="you@example.com"
          required
          type="email"
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label className="font-normal text-muted-foreground" htmlFor="password">
          Password
        </Label>
        <div className="relative">
          <Input
            aria-describedby={passwordHint ? "password-hint" : undefined}
            autoComplete={passwordAutoComplete}
            className={`${inputClassName} pr-10`}
            id="password"
            name="password"
            placeholder="&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;"
            required
            type={showPassword ? "text" : "password"}
          />
          <button
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-foreground"
            onClick={togglePassword}
            type="button"
          >
            {showPassword ? (
              <EyeOffIcon className="size-4" />
            ) : (
              <EyeIcon className="size-4" />
            )}
            <span className="sr-only">
              {showPassword ? "Hide password" : "Show password"}
            </span>
          </button>
        </div>
        {passwordHint ? (
          <p className="text-xs text-muted-foreground" id="password-hint">
            {passwordHint}
          </p>
        ) : null}
      </div>

      {children}
    </Form>
  );
}
