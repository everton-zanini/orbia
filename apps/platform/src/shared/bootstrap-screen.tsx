import { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

type State<T> =
  { status: 'loading' } | { status: 'ok'; data: T } | { status: 'error'; code: string };

// Tela mínima da F1 etapa 3: lê o bootstrap da entrada e mostra o contexto resolvido pelo Worker.
export function BootstrapScreen<T>(props: {
  endpoint: string;
  title: (data: T) => string;
  details: (data: T) => string;
}) {
  const [state, setState] = useState<State<T>>({ status: 'loading' });
  const { endpoint } = props;

  useEffect(() => {
    fetch(endpoint)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${String(res.status)}`);
        setState({ status: 'ok', data: (await res.json()) as T });
      })
      .catch((err: unknown) => {
        setState({ status: 'error', code: String(err) });
      });
  }, [endpoint]);

  return (
    <main className="mx-auto max-w-md p-6">
      <Card>
        <CardHeader>
          <CardTitle data-testid="title">
            {state.status === 'ok'
              ? props.title(state.data)
              : state.status === 'error'
                ? 'Indisponível'
                : 'Carregando…'}
          </CardTitle>
          <CardDescription data-testid="path">{window.location.pathname}</CardDescription>
        </CardHeader>
        <CardContent data-testid="details">
          {state.status === 'ok'
            ? props.details(state.data)
            : state.status === 'error'
              ? state.code
              : null}
        </CardContent>
      </Card>
    </main>
  );
}
