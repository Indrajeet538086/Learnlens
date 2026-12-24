// the logged in user, every protected route gets it from @CurrentUser()
export type AppUser = {
  id: string;
  name: string;
  email: string;
  role: string; // "user" or "admin"
};

declare module "@nestjs/authentication" {
  interface AuthenticationTypes {
    user: AppUser;
  }
}
