import React from 'react';
import AssistantPage from '../../../shared/components/AssistantPage.jsx';
import { Page } from '../../../shared/components/ui.jsx';

/** CUSTOMER → AI Assistant: full-page chat against the CompanyOS AI backend. */
export default function CustomerAssistantPage() {
  return (
    <Page
      title="AI Assistant"
      subtitle="Service guidance, request status, payment questions and navigation — powered by the CompanyOS AI workflow with role-aware context."
    >
      <AssistantPage app="user" title="Customer AI Assistant" />
    </Page>
  );
}
