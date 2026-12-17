# auth slice

Accounts and sessions. Owns the `users` collection. Registers and signs users in (bcrypt, same answer and timing for unknown email and wrong password, 10 attempts per minute per IP), issues the httpOnly `ff_session` cookie, and provides the `guard` that other slices' routes use to require a signed-in user. Web: the sign-in screen and `useSession`.
