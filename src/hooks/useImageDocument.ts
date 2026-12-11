import { useCallback, useEffect, useRef, useState } from 'react';
import { FileValidationError, loadImageFile } from '../lib/imageLoader';
import type { DecodedImage } from '../types/safeshare';

export function useImageDocument() {
  const [image, setImage] = useState<DecodedImage | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const imageRef = useRef<DecodedImage | null>(null);
  const loadSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      imageRef.current?.bitmap.close();
      imageRef.current = null;
    };
  }, []);

  const loadFile = useCallback(async (file: File): Promise<boolean> => {
    const requestSeq = ++loadSeqRef.current;
    setIsLoading(true);
    setError(null);

    try {
      const decoded = await loadImageFile(file);

      if (!mountedRef.current || requestSeq !== loadSeqRef.current) {
        decoded.bitmap.close();
        return false;
      }

      imageRef.current?.bitmap.close();
      imageRef.current = decoded;
      setImage(decoded);
      return true;
    } catch (err) {
      if (!mountedRef.current || requestSeq !== loadSeqRef.current) {
        return false;
      }
      const message =
        err instanceof FileValidationError
          ? err.message
          : 'Failed to load this image. Please try a different JPG, PNG, or WebP file.';
      setError(message);
      return false;
    } finally {
      if (mountedRef.current && requestSeq === loadSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  const clearImage = useCallback(() => {
    loadSeqRef.current += 1;
    imageRef.current?.bitmap.close();
    imageRef.current = null;
    setImage(null);
    setError(null);
    setIsLoading(false);
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  return {
    image,
    isLoading,
    error,
    loadFile,
    clearImage,
    clearError,
  };
}
