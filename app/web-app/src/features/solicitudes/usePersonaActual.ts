import { useMemo } from 'react';
import { useAuth } from '../../shared/contexts/AuthContext';
import { Persona } from './types';

/** El usuario logueado como solicitante (nombre y correo salen de su cuenta). */
export function usePersonaActual(): Persona | null {
  const { user } = useAuth();
  return useMemo(
    () =>
      user
        ? {
            id: user.id,
            nombre: [user.name, user.lastName].filter(Boolean).join(' '),
            correo: user.email,
          }
        : null,
    [user],
  );
}
