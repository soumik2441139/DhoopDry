import * as path from 'path'
import { Duration, RemovalPolicy, Stack, StackProps, CfnOutput } from 'aws-cdk-lib'
import { Construct } from 'constructs'
import * as apigw from 'aws-cdk-lib/aws-apigateway'
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb'
import * as lambda from 'aws-cdk-lib/aws-lambda'
import * as logs from 'aws-cdk-lib/aws-logs'
import * as s3 from 'aws-cdk-lib/aws-s3'
import * as sqs from 'aws-cdk-lib/aws-sqs'
import * as sources from 'aws-cdk-lib/aws-lambda-event-sources'
import * as assets from 'aws-cdk-lib/aws-ecr-assets'
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch'
import * as scheduler from 'aws-cdk-lib/aws-scheduler'
import * as targets from 'aws-cdk-lib/aws-scheduler-targets'
import * as iam from 'aws-cdk-lib/aws-iam'

function hostedCorsOrigins(config: string | undefined): string {
  const origins = (config || '').split(',').map(origin => origin.trim()).filter(Boolean)
  for (const origin of origins) {
    let parsed: URL
    try {
      parsed = new URL(origin)
    } catch {
      throw new Error('DHOOPDRY_ALLOWED_ORIGINS must contain exact HTTPS origins')
    }
    if (parsed.protocol !== 'https:' || parsed.origin !== origin || parsed.hostname.includes('*')) {
      throw new Error('DHOOPDRY_ALLOWED_ORIGINS must contain exact HTTPS origins without paths or wildcards')
    }
  }
  return [...new Set(origins)].join(',')
}

export class DhoopDryStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props)
    const cache = new s3.Bucket(this, 'CacheBucket', { blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true, encryption: s3.BucketEncryption.S3_MANAGED, versioned: true,
      lifecycleRules: [{ prefix: 'jobs/v1/', expiration: Duration.days(2),
        noncurrentVersionExpiration: Duration.days(2) }],
      removalPolicy: RemovalPolicy.RETAIN })
    const terrain = new s3.Bucket(this, 'TerrainBucket', { blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true, encryption: s3.BucketEncryption.S3_MANAGED, versioned: true,
      removalPolicy: RemovalPolicy.RETAIN })
    const profiles = new dynamodb.Table(this, 'ProfilesTable', { partitionKey: { name: 'profile_id', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST, timeToLiveAttribute: 'expires_at',
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true }, removalPolicy: RemovalPolicy.RETAIN })
    const weather = new dynamodb.Table(this, 'WeatherCacheTable', { partitionKey: { name: 'cache_key', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST, timeToLiveAttribute: 'expires_at',
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true }, removalPolicy: RemovalPolicy.RETAIN })
    const terrainImage = process.env.DHOOPDRY_ENABLE_TERRAIN === 'true'
    const terrainRevision = process.env.DHOOPDRY_TERRAIN_MANIFEST_SHA256 || ''
    if (terrainImage && !/^[a-f0-9]{64}$/.test(terrainRevision)) {
      throw new Error('A verified DHOOPDRY_TERRAIN_MANIFEST_SHA256 is required for the terrain image')
    }
    const buildingImage = process.env.DHOOPDRY_ENABLE_BUILDINGS === 'true'
    const buildingRevision = process.env.DHOOPDRY_BUILDING_CATALOG_SHA256 || ''
    if (buildingImage && !/^[a-f0-9]{64}$/.test(buildingRevision)) {
      throw new Error('A verified DHOOPDRY_BUILDING_CATALOG_SHA256 is required for the buildings image')
    }
    const imageTarget = terrainImage ? (buildingImage ? 'combined' : 'terrain') : (buildingImage ? 'buildings' : 'standard')
    const logGroup = new logs.LogGroup(this, 'ApiLogs', { retention: logs.RetentionDays.ONE_WEEK })
    const fn = new lambda.DockerImageFunction(this, 'ApiFunction', { code: lambda.DockerImageCode.fromImageAsset(path.join(__dirname, '../../backend'),
      { platform: assets.Platform.LINUX_AMD64, target: imageTarget,
        exclude: [...(terrainImage ? [] : ['terrain-assets', 'terrain-assets/**']),
          ...(buildingImage ? [] : ['building-assets', 'building-assets/**'])],
        buildArgs: { BUILDKIT_INLINE_CACHE: '0', ...(terrainImage ? { TERRAIN_MANIFEST_SHA256: terrainRevision } : {}),
          ...(buildingImage ? { BUILDING_CATALOG_SHA256: buildingRevision } : {}) } }),
      memorySize: 1024, timeout: Duration.seconds(25), architecture: lambda.Architecture.X86_64,
      environment: { APP_ENV: 'production', S3_CACHE_BUCKET: cache.bucketName, S3_TERRAIN_BUCKET: terrain.bucketName,
        DYNAMODB_PROFILES_TABLE: profiles.tableName, DYNAMODB_WEATHER_CACHE_TABLE: weather.tableName,
        ALLOWED_ORIGINS: hostedCorsOrigins(process.env.DHOOPDRY_ALLOWED_ORIGINS), DEV_FIXTURE_MODE: 'false' },
      logGroup, loggingFormat: lambda.LoggingFormat.JSON, applicationLogLevelV2: lambda.ApplicationLogLevel.INFO,
      tracing: lambda.Tracing.ACTIVE })
    profiles.grantReadWriteData(fn)
    weather.grantReadWriteData(fn)
    if (process.env.DHOOPDRY_ENABLE_ADVISOR === 'true') {
      fn.addEnvironment('AI_ADVISOR_ENABLED', 'true')
      const profile = process.env.DHOOPDRY_BEDROCK_PROFILE_ARN
      if (profile) {
        const match = /^arn:aws:bedrock:([a-z0-9-]+):(\d{12}):inference-profile\/([a-z0-9.:-]+)$/.exec(profile)
        const models = (process.env.DHOOPDRY_BEDROCK_DESTINATION_ARNS || '').split(',').filter(Boolean)
        if (!match || match[1] !== this.region || match[2] !== this.account || !models.length ||
            models.some(model => {
              const destination = /^arn:aws:bedrock:[a-z0-9-]+::foundation-model\/([a-z0-9.:-]+)$/.exec(model)
              return !destination || !match[3].endsWith('.' + destination[1])
            })) {
          throw new Error('Advisor requires the exact approved AWS inference profile and its matching destination models')
        }
        fn.addEnvironment('BEDROCK_REGION', this.region)
        fn.addEnvironment('BEDROCK_MODEL_ID', profile)
        for (const name of ['AI_INPUT_USD_PER_MILLION', 'AI_OUTPUT_USD_PER_MILLION']) {
          const configured = process.env[name]
          if (configured && /^\d+(\.\d+)?$/.test(configured)) fn.addEnvironment(name, configured)
        }
        fn.addToRolePolicy(new iam.PolicyStatement({ actions: ['bedrock:InvokeModel'], resources: [profile] }))
        fn.addToRolePolicy(new iam.PolicyStatement({
          actions: ['bedrock:InvokeModel'],
          resources: models,
          conditions: { StringEquals: { 'bedrock:InferenceProfileArn': profile } },
        }))
      }
    }
    const api = new apigw.LambdaRestApi(this, 'Api', { handler: fn, proxy: true,
      deployOptions: { stageName: 'staging', tracingEnabled: true, metricsEnabled: true, throttlingRateLimit: 2, throttlingBurstLimit: 4 } })
    const dashboard = new cloudwatch.Dashboard(this, 'RuntimeDashboard')
    dashboard.addWidgets(
      new cloudwatch.GraphWidget({ title: 'API traffic and errors', left: [api.metricCount(), api.metricClientError(), api.metricServerError()] }),
      new cloudwatch.GraphWidget({ title: 'API and Lambda latency', left: [api.metricLatency(), fn.metricDuration()] }),
      new cloudwatch.GraphWidget({ title: 'Lambda errors and throttles', left: [fn.metricErrors(), fn.metricThrottles()] }),
    )
    if (process.env.DHOOPDRY_ENABLE_JOBS === 'true') {
      const jobs = new dynamodb.Table(this, 'AnalysisJobs', { partitionKey: { name: 'job_id', type: dynamodb.AttributeType.STRING },
        billingMode: dynamodb.BillingMode.PAY_PER_REQUEST, timeToLiveAttribute: 'expires_at' })
      const dlq = new sqs.Queue(this, 'AnalysisDeadLetters', { fifo: true, encryption: sqs.QueueEncryption.SQS_MANAGED,
        enforceSSL: true, retentionPeriod: Duration.days(3) })
      const queue = new sqs.Queue(this, 'AnalysisQueue', { fifo: true, encryption: sqs.QueueEncryption.SQS_MANAGED,
        enforceSSL: true, visibilityTimeout: Duration.seconds(180), retentionPeriod: Duration.days(1),
        deadLetterQueue: { queue: dlq, maxReceiveCount: 3 } })
      jobs.grantReadWriteData(fn)
      queue.grantSendMessages(fn)
      cache.grantReadWrite(fn, 'jobs/v1/*')
      fn.addEnvironment('QUEUE_URL', queue.queueUrl)
      fn.addEnvironment('DYNAMODB_JOBS_TABLE', jobs.tableName)
      fn.addEventSource(new sources.SqsEventSource(queue, { batchSize: 1, maxConcurrency: 2 }))
      dashboard.addWidgets(new cloudwatch.GraphWidget({ title: 'Analysis queue and dead letters',
        left: [queue.metricApproximateNumberOfMessagesVisible(), dlq.metricApproximateNumberOfMessagesVisible()] }))
    }
    if (process.env.DHOOPDRY_ENABLE_FORECAST_REFRESH === 'true') {
      new scheduler.Schedule(this, 'DemoForecastRefresh', {
        schedule: scheduler.ScheduleExpression.rate(Duration.minutes(15)),
        target: new targets.LambdaInvoke(fn, { input: scheduler.ScheduleTargetInput.fromObject({
          task: 'forecast_refresh', location: { latitude: 20.2961, longitude: 85.8245 },
        }), retryAttempts: 1, maxEventAge: Duration.minutes(5) }),
      })
    }
    new CfnOutput(this, 'ApiUrl', { value: api.url })
    new CfnOutput(this, 'CacheBucketName', { value: cache.bucketName })
    new CfnOutput(this, 'ProfilesTableName', { value: profiles.tableName })
    new CfnOutput(this, 'WeatherCacheTableName', { value: weather.tableName })
  }
}
