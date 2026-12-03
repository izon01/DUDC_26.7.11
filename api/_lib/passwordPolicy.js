// Password rule from the DUDC security checklist (item 7). The client-side
// twin is src/utils/passwordPolicy.js — keep the two in sync.
export const PASSWORD_MIN_LENGTH = 9;
export const PASSWORD_HINT = "영문 대·소문자, 숫자, 특수문자 포함 9자 이상";

const SPECIAL_CHAR = /[!-/:-@[-`{-~]/;
const EASY_TO_GUESS = /password|passw0rd|p@ssw0rd|qwer|asdf|zxcv|1234|admin|(.)\1\1/i;

// Returns an error message, or null when the password is acceptable.
export function passwordError(password) {
  const meetsRule =
    typeof password === "string" &&
    password.length >= PASSWORD_MIN_LENGTH &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /[0-9]/.test(password) &&
    SPECIAL_CHAR.test(password);
  if (!meetsRule) return "비밀번호는 영문 대·소문자, 숫자, 특수문자를 모두 포함해 9자 이상이어야 합니다.";
  if (EASY_TO_GUESS.test(password)) {
    return "추측하기 쉬운 비밀번호입니다. 1234, qwer, admin이나 같은 문자 3번 반복은 쓸 수 없습니다.";
  }
  return null;
}
