
  // Restore one unresolved machine-payment prompt when the app is opened.
  // Closing the card hides only the card; the suggestion remains in History.
  const pendingPaymentPromptShownRef = useRef(false);
  useEffect(() => {
    if (!appReady || pendingPaymentPromptShownRef.current) return;
    pendingPaymentPromptShownRef.current = true;
    // Only genuinely new, unhandled payment suggestions may reopen on app launch.
    // "Để sau" is persisted as deferred and must remain in History without reopening.
    const pending = proactiveSuggestionsRef.current.find((item) =>
      (item.group === 'bank_transfer' || item.group === 'deposit_debt') &&
      item.status === 'pending'
    );
    if (pending) setActiveProactiveBanner(pending);
  }, [appReady]);
