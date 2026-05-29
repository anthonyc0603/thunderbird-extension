import { useState } from 'react'
import { MessageCircle, Vault, BookOpen, Link2, Settings, Bug, Mail } from 'lucide-react'

// Tab components
import AskTab from './tabs/AskTab'
import VaultTab from './tabs/VaultTab'
import TopicsTab from './tabs/TopicsTab'
import ConnectTab from './tabs/ConnectTab'
import SettingsTab from './tabs/SettingsTab'
import DebugTab from './tabs/DebugTab'
import SetlTab from './tabs/SetlTab'

export default function App() {
  const [activeTab, setActiveTab] = useState('ask')

  const tabs = [
    { id: 'ask', label: 'Ask', icon: MessageCircle, component: AskTab },
    { id: 'vault', label: 'Vault', icon: Vault, component: VaultTab },
    { id: 'topics', label: 'Topics', icon: BookOpen, component: TopicsTab },
    { id: 'connect', label: 'Connect', icon: Link2, component: ConnectTab },
    { id: 'settings', label: 'Settings', icon: Settings, component: SettingsTab },
    { id: 'debug', label: 'Debug', icon: Bug, component: DebugTab },
    { id: 'setl', label: 'SETL', icon: Mail, component: SetlTab },
  ]

  return (
    <div className="app-shell flex h-full">
      <nav className="tabs w-20 bg-white border-r border-gray-200 flex flex-col items-center py-2 gap-2" aria-label="AI companion sections">
        {tabs.map((tab) => {
          const IconComponent = tab.icon
          return (
            <button
              key={tab.id}
              className={`tab p-3 rounded-lg transition-colors ${
                activeTab === tab.id
                  ? 'bg-blue-100 text-blue-600'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
              onClick={() => setActiveTab(tab.id)}
              type="button"
              aria-label={tab.label}
              title={tab.label}
            >
              <IconComponent size={20} />
            </button>
          )
        })}
      </nav>

      <main className="tab-panels flex-1 overflow-hidden">
        {tabs.map((tab) => {
          const TabComponent = tab.component
          return (
            <section
              key={tab.id}
              className={`panel h-full ${activeTab === tab.id ? 'block' : 'hidden'}`}
              role="region"
              aria-label={`${tab.label} panel`}
              style={{ display: activeTab === tab.id ? 'flex' : 'none' }}
            >
              <TabComponent />
            </section>
          )
        })}
      </main>
    </div>
  )
}
