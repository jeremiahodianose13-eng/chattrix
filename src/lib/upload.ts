import { LIMITS, type UploadedFileResult } from '../types';

export async function uploadMediaFile(file: File): Promise<UploadedFileResult> {
  if (file.size > LIMITS.FILE_SIZE_MAX) {
    throw new Error('File exceeds the 25 MB limit.');
  }

  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch('/api/upload', {
    method: 'POST',
    body: formData,
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data?.error || 'Could not upload file.');
  }

  return data as UploadedFileResult;
}
