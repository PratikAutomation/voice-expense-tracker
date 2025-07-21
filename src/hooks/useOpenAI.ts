const apiKey = import.meta.env.VITE_OPENAI_API_KEY as string | undefined;

export const useOpenAI = () => {
  if (!apiKey) {
    return {
      isConfigured: false,
      error: 'OpenAI key missing',
      setApiKey: () => false,
      clearApiKey: () => {},
      makeRequest: async () => {
        throw new Error('OpenAI key missing');
      },
    };
  }

  const makeRequest = async (url: string, options: RequestInit = {}) =>
    fetch(url, {
      ...options,
      headers: {
        ...(options.headers ?? {}),
        Authorization: `Bearer ${apiKey}`,
      },
    });

  return {
    isConfigured: true,
    error: null,
    setApiKey: () => true,
    clearApiKey: () => {},
    makeRequest,
  };
};
