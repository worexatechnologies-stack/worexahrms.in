export function ok<T>(data: T = null as T, message = 'OK') {
  return {
    success: true,
    message,
    data,
  };
}
