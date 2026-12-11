import type { ChatThread, Course, ScheduleEvent } from '../types.js';

export const COURSE_DATA: Course = {
  id: 'bachelor-of-excellence',
  title: 'Bachelor of Excellence',
  term: '2026 Curriculum',
  instructor: 'Bachelor of Excellence Faculty',
  lectures: [
    {
      id: 'mod-01',
      code: '01',
      title: 'Time Series',
      overview:
        'Analysis and forecasting of time-indexed data: trend and seasonality decomposition, stationarity testing, autocorrelation, and ARIMA / exponential smoothing models.',
      topics: [
        'Trend, seasonality, cyclical, and residual decomposition',
        'Stationarity, differencing, and ADF test',
        'ACF / PACF plots and AR, MA, ARMA, ARIMA models',
        'Rolling-window cross-validation and forecasting metrics (MAPE, RMSE)',
      ],
      keyTerms: ['Stationarity', 'Autocorrelation (ACF)', 'ARIMA', 'Seasonality', 'Walk-Forward Validation'],
    },
    {
      id: 'mod-02',
      code: '02',
      title: 'Computer Networks',
      overview:
        'Computer networking fundamentals across the OSI and TCP/IP stacks: IP addressing, subnetting, routing protocols, switching, DNS, HTTP, and packet inspection.',
      topics: [
        'OSI 7-layer model vs. TCP/IP architecture',
        'IPv4/IPv6 addressing, CIDR notation, and subnetting',
        'TCP vs. UDP transport, handshakes, and congestion control',
        'VLANs, routing tables, NAT, DHCP, and DNS resolution',
      ],
      keyTerms: ['CIDR Subnetting', 'TCP 3-Way Handshake', 'Routing Table', 'NAT', 'DNS'],
    },
    {
      id: 'mod-03',
      code: '03',
      title: 'Machine Learning',
      overview:
        'Supervised and unsupervised learning foundations: linear and tree-based models, regularization, evaluation metrics, cross-validation, and clustering.',
      topics: [
        'Supervised regression and classification algorithms',
        'Bias-variance tradeoff, L1/L2 regularization, and overfitting',
        'K-fold cross-validation, ROC-AUC, precision, and recall',
        'Unsupervised clustering (K-Means, DBSCAN) and PCA',
      ],
      keyTerms: ['Bias-Variance Tradeoff', 'Regularization', 'Cross-Validation', 'ROC-AUC', 'PCA'],
    },
    {
      id: 'mod-04',
      code: '04',
      title: 'Kotlin',
      overview:
        'Modern concise JVM and multiplatform programming with Kotlin: null safety, data classes, extension functions, higher-order functions, and coroutines.',
      topics: [
        'Null safety (nullable types, safe calls, Elvis operator)',
        'Data classes, sealed hierarchies, and object singletons',
        'Extension functions, lambdas, and collection pipelines',
        'Asynchronous programming with Kotlin Coroutines and Flow',
      ],
      keyTerms: ['Null Safety', 'Data Class', 'Sealed Class', 'Extension Function', 'Coroutines'],
    },
    {
      id: 'mod-05',
      code: '05',
      title: 'Java OOP',
      overview:
        'Object-oriented software design in Java: encapsulation, inheritance, polymorphism, interfaces, generics, exception handling, and SOLID design principles.',
      topics: [
        'Classes, constructors, visibility modifiers, and encapsulation',
        'Inheritance, abstract classes, interfaces, and polymorphism',
        'Java Collections Framework and Generics',
        'Checked vs. unchecked exceptions and SOLID principles',
      ],
      keyTerms: ['Encapsulation', 'Polymorphism', 'Interface', 'Generics', 'SOLID Principles'],
    },
    {
      id: 'mod-06',
      code: '06',
      title: 'J2EE',
      overview:
        'Enterprise Java web architectures: Servlets, JSP, MVC request lifecycle, JPA/Hibernate ORM, dependency injection, and RESTful backend services.',
      topics: [
        'Servlet container lifecycle, filters, and HTTP session management',
        'MVC pattern with JSP/JSTL and Jakarta Faces',
        'Persistence with JPA, entity relationships, and JPQL',
        'Enterprise service layers, transactions, and REST endpoints',
      ],
      keyTerms: ['Servlet Lifecycle', 'MVC Pattern', 'JPA / Hibernate', 'Dependency Injection', 'JPQL'],
    },
    {
      id: 'mod-07',
      code: '07',
      title: 'Internet of Things',
      overview:
        'Connected embedded systems and sensor architectures: microcontrollers (ESP32/Arduino), GPIO/I2C/SPI protocols, MQTT/CoAP messaging, and edge telemetry.',
      topics: [
        'Sensors, actuators, ADC/PWM, and microcontroller architecture',
        'Hardware buses: UART, I2C, and SPI communication',
        'Lightweight IoT protocols: MQTT broker/topics and CoAP',
        'Power management, edge preprocessing, and cloud ingestion',
      ],
      keyTerms: ['MQTT Broker', 'GPIO / PWM', 'I2C & SPI', 'Edge Computing', 'Telemetry'],
    },
    {
      id: 'mod-08',
      code: '08',
      title: 'Cybersecurity',
      overview:
        'Defensive and offensive security principles: CIA triad, symmetric/asymmetric cryptography, web vulnerabilities (OWASP Top 10), network hardening, and IAM.',
      topics: [
        'Confidentiality, Integrity, Availability (CIA) & threat modeling',
        'Cryptography: AES, RSA, hashing, TLS, and PKI certificates',
        'Web application security and OWASP Top 10 mitigations',
        'Authentication, RBAC, firewalls, and intrusion detection',
      ],
      keyTerms: ['CIA Triad', 'OWASP Top 10', 'TLS / PKI', 'Zero Trust', 'SQL Injection'],
    },
    {
      id: 'mod-09',
      code: '09',
      title: 'Entrepreneurial Culture',
      overview:
        'Building ventures from idea to market: opportunity discovery, Lean Startup validation, Business Model Canvas, unit economics, and pitching.',
      topics: [
        'Design thinking and problem-solution fit validation',
        'Business Model Canvas and Value Proposition Design',
        'MVP experimentation, CAC/LTV, and go-to-market strategy',
        'Startup financing stages and investor pitch structure',
      ],
      keyTerms: ['Business Model Canvas', 'MVP', 'Value Proposition', 'CAC / LTV', 'Product-Market Fit'],
    },
    {
      id: 'mod-10',
      code: '10',
      title: 'Content Management Systems',
      overview:
        'Content Management Systems architecture and customization: headless vs. monolithic CMS, custom content types, themes, plugins, and SEO/performance.',
      topics: [
        'Monolithic (WordPress/Drupal) vs. Headless CMS (Strapi/Contentful)',
        'Content modeling, taxonomies, and role-based publishing workflows',
        'Theme templating, plugin hooks, and REST/GraphQL content APIs',
        'Caching, media optimization, and CMS security hardening',
      ],
      keyTerms: ['Headless CMS', 'Content Modeling', 'Taxonomy', 'Hooks & Plugins', 'Static Caching'],
    },
    {
      id: 'mod-11',
      code: '11',
      title: 'DataBase',
      overview:
        'Relational and analytical database engineering: ER modeling, normalization (1NF–BCNF), complex SQL joins, indexing, transactions (ACID), and NoSQL tradeoffs.',
      topics: [
        'Conceptual ER modeling and relational schema normalization',
        'SQL DDL/DML, multi-table JOINs, CTEs, and window functions',
        'B-Tree indexing, query execution plans, and optimization',
        'ACID transactions, concurrency isolation, and NoSQL overview',
      ],
      keyTerms: ['Normalization (BCNF)', 'ACID Transactions', 'B-Tree Index', 'Window Functions', 'Foreign Key'],
    },
    {
      id: 'mod-12',
      code: '12',
      title: 'Machine Learning',
      overview:
        'Applied machine learning pipelines and automation: feature engineering, hyperparameter optimization, ensemble pipelines, model selection, and deployment.',
      topics: [
        'End-to-end scikit-learn ColumnTransformer and Pipeline workflows',
        'Automated hyperparameter search (Grid, Random, Bayesian)',
        'Gradient boosting ensembles (XGBoost, LightGBM)',
        'Model serialization, evaluation tracking, and inference APIs',
      ],
      keyTerms: ['Pipeline', 'Hyperparameter Tuning', 'Gradient Boosting', 'Feature Engineering', 'AutoML'],
    },
    {
      id: 'mod-13',
      code: '13',
      title: 'Technical English',
      overview:
        'Technical and professional English for software engineering and data roles: technical documentation, academic reading, oral presentations, and workplace communication.',
      topics: [
        'Technical vocabulary for computer science, networks, and AI',
        'Writing clear documentation, READMEs, and executive summaries',
        'Structured technical presentations and Q&A fluency',
        'Professional emails, CV crafting, and technical interviews',
      ],
      keyTerms: ['Technical Documentation', 'Signposting', 'Executive Summary', 'Collocations', 'Active Voice'],
    },
  ],
};

export const UPCOMING_SCHEDULE: ScheduleEvent[] = [];

export const INITIAL_CHATS: ChatThread[] = [];

