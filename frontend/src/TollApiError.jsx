import React from 'react';

export default function TollApiError({
    message,
    onRetry,
    retrying = false,
}) {
    if (!message) return null;

    return (
        <section
            className="toll-section"
            role="alert"
            aria-live="assertive"
            style={{
                borderLeft: '4px solid #b45309',
                padding: '1.25rem',
                marginBottom: '1rem',
            }}
        >
            <p className="section-kicker">TOLL SERVICE NOTICE</p>

            <h2 style={{ margin: '0.35rem 0' }}>
                Toll information unavailable
            </h2>

            <p>{message}</p>

            <p style={{ fontSize: '.85rem', opacity: 0.8 }}>
                Totals and recent activity are hidden until we can
                verify the data.
            </p>

            {onRetry && (
                <button
                    type="button"
                    className="text-button"
                    onClick={onRetry}
                    disabled={retrying}
                >
                    {retrying ? 'Retrying…' : 'Try again'}
                </button>
            )}
        </section>
    );
}
